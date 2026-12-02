import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Vite supplies this value in the app; use the default /api in Node.
const source = (await readFile(new URL('../src/api/apiClient.js', import.meta.url), 'utf8'))
  .replace('import.meta.env.VITE_API_BASE_URL', 'undefined');
const { apiRequest } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

function mockBrowser(t, pathname, responses, { search = '', hash = '' } = {}) {
  const location = { pathname, search, hash, href: pathname };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    assert.ok(responses.length, `Unexpected request: ${url}`);
    return responses.shift();
  });
  const previousWindow = globalThis.window;
  globalThis.window = { location };
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  return { location, calls };
}

const unauthorized = () => new Response(JSON.stringify({ message: 'Authentication required' }), { status: 401 });

for (const pathname of ['/', '/ai-readiness', '/admin-assessment', '/register', '/quiz', '/quiz/token', '/complete/id', '/sub-quiz/id', '/sub-complete/id', '/login']) {
  test(`anonymous session check keeps public page ${pathname} open`, async (t) => {
    const { location, calls } = mockBrowser(t, pathname, [unauthorized()]);
    await assert.rejects(apiRequest('/auth/me'), { status: 401 });
    assert.equal(location.href, pathname);
    assert.deepEqual(calls, ['/api/auth/me']);
  });
}

test('anonymous visitors can load the public assessment catalog', async (t) => {
  const templates = [{ id: 'template', code: 'ai-readiness' }];
  const { location } = mockBrowser(t, '/', [new Response(JSON.stringify(templates))]);
  assert.deepEqual(await apiRequest('/entities/AssessmentTemplate'), templates);
  assert.equal(location.href, '/');
});

for (const pathname of ['/admin', '/admin/customers']) {
  test(`expired session on ${pathname} tries refresh then redirects to login`, async (t) => {
    const { location, calls } = mockBrowser(t, pathname, [unauthorized(), unauthorized()], { search: '?page=2', hash: '#list' });
    await assert.rejects(apiRequest('/auth/me'), { status: 401 });
    assert.deepEqual(calls, ['/api/auth/me', '/api/auth/refresh']);
    assert.equal(location.href, `/login?from=${encodeURIComponent(`${pathname}?page=2#list`)}`);
  });
}

test('successful admin refresh retries the original request', async (t) => {
  const user = { id: 'admin', role: 'admin' };
  const { location, calls } = mockBrowser(t, '/admin', [unauthorized(), new Response('{}'), new Response(JSON.stringify(user))]);
  assert.deepEqual(await apiRequest('/auth/me'), user);
  assert.deepEqual(calls, ['/api/auth/me', '/api/auth/refresh', '/api/auth/me']);
  assert.equal(location.href, '/admin');
});
