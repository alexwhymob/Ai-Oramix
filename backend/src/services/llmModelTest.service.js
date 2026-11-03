import { createProviderClient } from './llm/llmClient.js';
import { resolveModelTestConfig } from './llmProviderConfig.service.js';

export function createModelTest({ resolveConfig = resolveModelTestConfig, createClient = createProviderClient } = {}) {
  return async function testModel(payload = {}) {
    const config = await resolveConfig(payload);
    const client = createClient(config);
    const schema = {
      type: 'object',
      properties: { section_1: { type: 'string' } },
      required: ['section_1'],
      additionalProperties: false
    };
    const [text, structured] = await Promise.all([
      runCheck(async () => {
        const result = await client.generateText({
          prompt: 'Reply with a short sentence confirming that the model can generate text.',
          auditOperation: 'model_test_text', signal: AbortSignal.timeout(45000)
        });
        if (typeof result !== 'string' || !result.trim()) throw Object.assign(new Error('Empty response'), { code: 'invalid_result' });
      }),
      runCheck(async () => {
        const result = await client.generateStructuredObject({
          schemaName: 'oramix_report_group_1', schema,
          systemPrompt: 'You are a consultant writing a short report.',
          userPrompt: 'Generate a JSON object matching the schema, with a short sentence in section_1.',
          auditOperation: 'model_test_json', signal: AbortSignal.timeout(45000)
        });
        if (!result || typeof result !== 'object' || Array.isArray(result) || Object.keys(result).length !== 1 || typeof result.section_1 !== 'string' || !result.section_1.trim()) {
          throw Object.assign(new Error('Invalid structured result'), { code: 'invalid_result' });
        }
      })
    ]);
    return { provider: config.LLM_PROVIDER, model: config.LLM_MODEL, text, structured };
  };
}

async function runCheck(check) {
  try {
    await check();
    return { success: true };
  } catch (error) {
    let message = 'The provider could not complete this test. Check the model and try again.';
    if (error?.status === 401 || error?.status === 403) message = 'The provider rejected the API key or access to this model.';
    else if (error?.status === 429) message = 'The provider reported a rate limit or quota issue.';
    else if (error?.status === 400 || error?.status === 404 || error?.status === 422) message = 'The provider rejected the request. This model may not support the required format or parameters.';
    else if (error?.code === 'invalid_result' || error?.code?.includes('invalid_json') || error?.code?.includes('empty_response')) message = 'The model returned an invalid or empty response.';
    else if (error?.name === 'TimeoutError' || error?.name === 'AbortError') message = 'The test timed out. Please try again.';
    return { success: false, message };
  }
}

export const testLlmModel = createModelTest();
