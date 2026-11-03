import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { LlmProviderConfig } from '../models/index.js';

const DEFAULT_MODELS = { openai: 'gpt-5.4', anthropic: 'claude-sonnet-4-20250514' };

const DEFAULT_CONFIG_KEY = 'default';

export async function resolveLlmRuntimeConfig() {
  const storedConfig = await migrateLegacyApiKeys(await LlmProviderConfig.findOne({ key: DEFAULT_CONFIG_KEY }).lean());
  const provider = normalizeProvider(storedConfig?.provider || env.LLM_PROVIDER || 'openai');
  const model = resolveModel(provider, storedConfig?.model || env.LLM_MODEL);
  const apiKey = resolveProviderApiKey(provider, storedConfig);

  return {
    LLM_PROVIDER: provider,
    LLM_MODEL: model,
    OPENAI_API_KEY: provider === 'openai' ? apiKey : env.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: provider === 'anthropic' ? apiKey : env.ANTHROPIC_API_KEY
  };
}

export async function getLlmProviderAdminConfig() {
  const storedConfig = await migrateLegacyApiKeys(await LlmProviderConfig.findOne({ key: DEFAULT_CONFIG_KEY }).lean());
  const provider = normalizeProvider(storedConfig?.provider || env.LLM_PROVIDER || 'openai');
  const model = resolveModel(provider, storedConfig?.model || env.LLM_MODEL);

  return {
    provider,
    model,
    providers: listSupportedProviders().map((item) => ({
      ...item,
      has_api_key: hasProviderApiKey(item.value, storedConfig),
      api_key_masked: maskApiKey(resolveProviderApiKey(item.value, storedConfig))
    }))
  };
}

export async function saveLlmProviderAdminConfig(payload = {}, actor = null) {
  const provider = normalizeProvider(payload.provider || env.LLM_PROVIDER || 'openai');
  const model = resolveModel(provider, payload.model || env.LLM_MODEL);
  const apiKeyField = getProviderApiKeyField(provider);
  const apiKey = payload.apiKey?.trim() || '';

  const update = {
    provider,
    model,
    updated_by_id: actor?.id || null
  };

  if (apiKey) {
    update[apiKeyField] = encryptApiKey(apiKey);
  }

  await LlmProviderConfig.updateOne(
    { key: DEFAULT_CONFIG_KEY },
    {
      $set: update,
      $setOnInsert: { key: DEFAULT_CONFIG_KEY }
    },
    { upsert: true, runValidators: true }
  );

  return getLlmProviderAdminConfig();
}

export function listSupportedProviders() {
  return [
    { value: 'openai', label: 'OpenAI' },
    { value: 'anthropic', label: 'Anthropic' }
  ];
}

export async function resolveModelTestConfig({ provider, model, apiKey = '' } = {}) {
  const normalizedProvider = normalizeProvider(provider);
  if (typeof model !== 'string' || !model.trim()) throw modelError('Select a model to test.', 400, 'missing_ai_model');
  const selectedModel = resolveModel(normalizedProvider, model);
  if (typeof apiKey !== 'string' || apiKey.length > 4096) throw modelError('Invalid API key', 400, 'invalid_ai_key');
  const stored = apiKey.trim() ? null : await LlmProviderConfig.findOne({ key: DEFAULT_CONFIG_KEY }).lean();
  const key = apiKey.trim() || resolveProviderApiKey(normalizedProvider, stored);
  if (!key) throw modelError('Configure an API key to test the model.', 400, 'missing_ai_key');
  return {
    LLM_PROVIDER: normalizedProvider,
    LLM_MODEL: selectedModel,
    OPENAI_API_KEY: normalizedProvider === 'openai' ? key : '',
    ANTHROPIC_API_KEY: normalizedProvider === 'anthropic' ? key : ''
  };
}

export async function listProviderModels(provider, apiKeyOverride = '', options = {}) {
  const normalizedProvider = normalizeProvider(provider);
  if (typeof apiKeyOverride !== 'string' || apiKeyOverride.length > 4096) throw modelError('Invalid API key', 400, 'invalid_ai_key');
  const storedConfig = apiKeyOverride.trim() ? null : await LlmProviderConfig.findOne({ key: DEFAULT_CONFIG_KEY }).lean();
  const apiKey = apiKeyOverride.trim() || resolveProviderApiKey(normalizedProvider, storedConfig);
  if (!apiKey) throw modelError('Configure an API key to load models.', 400, 'missing_ai_key');
  const fetcher = options.fetch || fetch;
  const models = [];
  let afterId;
  const seenCursors = new Set();
  do {
    const url = new URL(normalizedProvider === 'openai' ? 'https://api.openai.com/v1/models' : 'https://api.anthropic.com/v1/models');
    if (normalizedProvider === 'anthropic') {
      url.searchParams.set('limit', '1000');
      if (afterId) url.searchParams.set('after_id', afterId);
    }
    const headers = normalizedProvider === 'openai'
      ? { Authorization: `Bearer ${apiKey}` }
      : { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
    let response;
    try { response = await fetcher(url.toString(), { headers, signal: AbortSignal.timeout(15000) }); }
    catch { throw modelError('Unable to contact the AI provider. Please retry.', 502, 'ai_models_unavailable'); }
    if (!response.ok) {
      const message = response.status === 401 || response.status === 403
        ? 'The provider rejected the API key or its permissions.'
        : `The provider could not list models (HTTP ${response.status}).`;
      throw modelError(message, 502, 'ai_models_unavailable');
    }
    let data;
    try { data = await response.json(); } catch { throw modelError('The provider returned an invalid model list.', 502, 'ai_models_unavailable'); }
    if (!Array.isArray(data?.data)) throw modelError('The provider returned an invalid model list.', 502, 'ai_models_unavailable');
    for (const item of data.data) {
      if (typeof item.id === 'string' && item.id) models.push({ id: item.id, label: item.display_name || item.id });
    }
    if (normalizedProvider !== 'anthropic' || !data.has_more) break;
    const cursor = data.last_id;
    if (typeof cursor !== 'string' || !cursor || seenCursors.has(cursor)) throw modelError('The provider returned an invalid model list.', 502, 'ai_models_unavailable');
    seenCursors.add(cursor);
    afterId = cursor;
  } while (true);
  return [...new Map(models.map((item) => [item.id, item])).values()];
}

function modelError(message, status, code) {
  return Object.assign(new Error(message), { status, code });
}

function resolveProviderApiKey(provider, storedConfig) {
  switch (provider) {
    case 'openai':
      return decryptApiKey(storedConfig?.openai_api_key) || env.OPENAI_API_KEY || '';
    case 'anthropic':
      return decryptApiKey(storedConfig?.anthropic_api_key) || env.ANTHROPIC_API_KEY || '';
    default:
      return '';
  }
}

function hasProviderApiKey(provider, storedConfig) {
  return Boolean(resolveProviderApiKey(provider, storedConfig));
}

function getProviderApiKeyField(provider) {
  return provider === 'anthropic' ? 'anthropic_api_key' : 'openai_api_key';
}

function normalizeProvider(provider) {
  if (!['openai', 'anthropic'].includes(provider)) {
    const error = new Error('Unsupported AI provider');
    error.code = 'unsupported_ai_provider';
    error.status = 400;
    throw error;
  }

  return provider;
}

function resolveModel(provider, model) {
  if (model == null || model === '') return DEFAULT_MODELS[provider];
  if (typeof model !== 'string' || !model.trim() || model.length > 256 || /[\r\n]/.test(model)) {
    throw modelError('Invalid AI model identifier', 400, 'invalid_ai_model');
  }
  return model.trim();
}

function maskApiKey(apiKey) {
  const value = String(apiKey || '').trim();
  if (!value) return null;
  if (value.length <= 8) return '********';
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

function encryptApiKey(value) {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function decryptApiKey(value) {
  if (!value) return '';
  if (!String(value).startsWith('enc:v1:')) return value;

  try {
    const [, version, ivValue, tagValue, encryptedValue] = String(value).split(':');
    if (version !== 'v1') return '';
    const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivValue, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, 'base64url')),
      decipher.final()
    ]).toString('utf8');
  } catch {
    const error = new Error('Unable to decrypt stored AI provider key');
    error.status = 500;
    error.code = 'llm_key_decryption_failed';
    throw error;
  }
}

function getEncryptionKey() {
  const configuredKey = env.LLM_CONFIG_ENCRYPTION_KEY || env.JWT_SECRET;
  if (!configuredKey) {
    const error = new Error('LLM_CONFIG_ENCRYPTION_KEY is required to store provider keys');
    error.status = 500;
    error.code = 'missing_llm_key_encryption_secret';
    throw error;
  }

  return createHash('sha256').update(configuredKey).digest();
}

async function migrateLegacyApiKeys(storedConfig) {
  if (!storedConfig) return storedConfig;

  const update = {};
  for (const field of ['openai_api_key', 'anthropic_api_key']) {
    if (storedConfig[field] && !String(storedConfig[field]).startsWith('enc:v1:')) {
      update[field] = encryptApiKey(storedConfig[field]);
      storedConfig[field] = update[field];
    }
  }

  if (Object.keys(update).length) {
    await LlmProviderConfig.updateOne({ key: DEFAULT_CONFIG_KEY }, { $set: update });
  }

  return storedConfig;
}
