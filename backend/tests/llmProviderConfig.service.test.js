import { afterEach, describe, expect, it, vi } from 'vitest';
import { LlmProviderConfig } from '../src/models/index.js';
import { listProviderModels, resolveLlmRuntimeConfig } from '../src/services/llmProviderConfig.service.js';

const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
afterEach(() => vi.restoreAllMocks());

describe('provider model discovery', () => {
  it('loads OpenAI models with the supplied key without querying storage', async () => {
    const find = vi.spyOn(LlmProviderConfig, 'findOne');
    const fetch = vi.fn().mockResolvedValue(response({ data: [{ id: 'new-model' }] }));
    await expect(listProviderModels('openai', 'new-key', { fetch })).resolves.toEqual([{ id: 'new-model', label: 'new-model' }]);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer new-key');
    expect(find).not.toHaveBeenCalled();
  });

  it('uses stored credentials and follows Anthropic pagination', async () => {
    vi.spyOn(LlmProviderConfig, 'findOne').mockReturnValue({ lean: vi.fn().mockResolvedValue({ anthropic_api_key: 'stored-key' }) });
    const fetch = vi.fn().mockResolvedValueOnce(response({ data: [{ id: 'first', display_name: 'First' }], has_more: true, last_id: 'first' }))
      .mockResolvedValueOnce(response({ data: [{ id: 'second', display_name: 'Second' }], has_more: false }));
    const result = await listProviderModels('anthropic', '', { fetch });
    expect(result.map((item) => item.id)).toEqual(['first', 'second']);
    expect(fetch.mock.calls[0][1].headers['x-api-key']).toBe('stored-key');
    expect(fetch.mock.calls[1][0]).toContain('after_id=first');
  });

  it('returns a safe error when provider rejects credentials', async () => {
    const fetch = vi.fn().mockResolvedValue(response({}, 401));
    await expect(listProviderModels('openai', 'secret', { fetch })).rejects.toMatchObject({ status: 502, code: 'ai_models_unavailable' });
  });

  it('preserves a configured model absent from any predefined list', async () => {
    vi.spyOn(LlmProviderConfig, 'findOne').mockReturnValue({ lean: vi.fn().mockResolvedValue({ provider: 'openai', model: 'future-model' }) });
    await expect(resolveLlmRuntimeConfig()).resolves.toMatchObject({ LLM_MODEL: 'future-model' });
  });
});
