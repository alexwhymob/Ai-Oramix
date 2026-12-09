import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = (await readFile(new URL('../src/api/entitiesClient.js', import.meta.url), 'utf8'))
  .replace("import { apiRequest } from './apiClient';", 'const apiRequest = globalThis.__entityTestRequest;');

test('filterAll retrieves every page for the requested pillar', async (t) => {
  const calls = [];
  const questions = Array.from({ length: 149 }, (_, id) => ({ id }));
  globalThis.__entityTestRequest = async (url) => {
    calls.push(url);
    const params = new URL(url, 'http://localhost').searchParams;
    assert.deepEqual(JSON.parse(params.get('q')), { pillar_code: 'seguranca' });
    return questions.slice(Number(params.get('skip') || 0), Number(params.get('skip') || 0) + Number(params.get('limit')));
  };
  t.after(() => { delete globalThis.__entityTestRequest; });
  const { createEntitiesClient } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  assert.deepEqual(await createEntitiesClient().Question.filterAll({ pillar_code: 'seguranca' }, 'order'), questions);
  assert.deepEqual(calls, [
    '/entities/Question?q=%7B%22pillar_code%22%3A%22seguranca%22%7D&sort_by=order&limit=100',
    '/entities/Question?q=%7B%22pillar_code%22%3A%22seguranca%22%7D&sort_by=order&limit=100&skip=100'
  ]);
});
