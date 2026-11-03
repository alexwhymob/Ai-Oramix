import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import * as authService from '../src/services/auth.service.js';
import { LlmProviderConfig } from '../src/models/index.js';
import { createModelTest } from '../src/services/llmModelTest.service.js';
import { resolveModelTestConfig } from '../src/services/llmProviderConfig.service.js';

const config = { LLM_PROVIDER: 'openai', LLM_MODEL: 'example-model', OPENAI_API_KEY: 'secret' };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('model test', () => {
  it('tests real text and report JSON requests using the selected model and unsaved key', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ output_text: 'Text works' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ output_text: '{"section_1":"Report works"}' }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const test = createModelTest({ resolveConfig: vi.fn().mockResolvedValue(config) });
    const result = await test({ provider: 'openai', model: 'example-model', apiKey: 'secret' });
    expect(result).toMatchObject({ text: { success: true }, structured: { success: true }, model: 'example-model' });
    const bodies = fetch.mock.calls.map((call) => JSON.parse(call[1].body));
    expect(bodies.every((body) => body.model === 'example-model')).toBe(true);
    expect(bodies[1].text.format.schema.required).toEqual(['section_1']);
    expect(fetch.mock.calls.every((call) => call[1].headers.Authorization === 'Bearer secret')).toBe(true);
  });

  it('checks Anthropic requests and rejects malformed report JSON', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ content: [{ type: 'text', text: 'Text works' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ content: [{ type: 'text', text: 'not JSON' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const anthropic = { LLM_PROVIDER: 'anthropic', LLM_MODEL: 'claude-example', ANTHROPIC_API_KEY: 'secret' };
    const test = createModelTest({ resolveConfig: vi.fn().mockResolvedValue(anthropic) });
    const result = await test();
    expect(result.text.success).toBe(true);
    expect(result.structured.success).toBe(false);
    expect(fetch.mock.calls.every((call) => call[1].headers['x-api-key'] === 'secret')).toBe(true);
  });

  it('reports each check separately and does not leak provider messages or keys', async () => {
    const client = { generateText: vi.fn().mockRejectedValue(Object.assign(new Error('secret'), { status: 401 })), generateStructuredObject: vi.fn().mockResolvedValue({ section_1: 5 }) };
    const test = createModelTest({ resolveConfig: vi.fn().mockResolvedValue(config), createClient: () => client });
    const result = await test();
    expect(result.text).toMatchObject({ success: false, message: expect.stringContaining('API key') });
    expect(result.structured).toMatchObject({ success: false, message: expect.stringContaining('invalid') });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('uses stored keys when no new key is provided without changing configuration', async () => {
    const find = vi.spyOn(LlmProviderConfig, 'findOne').mockReturnValue({ lean: vi.fn().mockResolvedValue({ openai_api_key: 'saved-key' }) });
    const update = vi.spyOn(LlmProviderConfig, 'updateOne');
    await expect(resolveModelTestConfig({ provider: 'openai', model: 'example-model' })).resolves.toMatchObject({ OPENAI_API_KEY: 'saved-key' });
    expect(find).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
  });

  it('restricts the test endpoint to admins', async () => {
    const app = createApp();
    await request(app).post('/api/users/ai-provider-model-test').send({}).expect(401);
    vi.spyOn(authService, 'getUserFromToken').mockResolvedValue({ id: 'user-1', role: 'ai_consultant' });
    await request(app).post('/api/users/ai-provider-model-test').set('Authorization', 'Bearer token').send({}).expect(403);
  });
});
