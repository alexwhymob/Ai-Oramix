import { afterEach, describe, expect, it, vi } from 'vitest';
import { User } from '../src/models/index.js';
import { startImpersonation, resolveImpersonation } from '../src/services/impersonation.service.js';

const admin = { id: 'admin-1', role: 'admin', email: 'admin@example.com' };
const target = { id: 'user-1', role: 'ai_consultant', active: true, auth_token_version: 2, password_hash: 'secret' };
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('temporary access', () => {
  it('uses the target permissions, hides credentials, and rejects a different administrator', async () => {
    vi.spyOn(User, 'findOne').mockResolvedValue(target);
    const { token } = await startImpersonation(admin, target.id);
    const user = await resolveImpersonation(admin, token);
    expect(user).toMatchObject({ id: target.id, role: 'ai_consultant', impersonation: { admin_id: admin.id } });
    expect(user.password_hash).toBeUndefined();
    await expect(resolveImpersonation({ ...admin, id: 'admin-2' }, token)).rejects.toMatchObject({ status: 403 });
  });

  it('fails closed after thirty minutes or when the target is disabled', async () => {
    vi.useFakeTimers();
    const find = vi.spyOn(User, 'findOne').mockResolvedValue(target);
    const { token } = await startImpersonation(admin, target.id);
    find.mockResolvedValueOnce({ ...target, active: false });
    await expect(resolveImpersonation(admin, token)).rejects.toMatchObject({ status: 403 });
    vi.advanceTimersByTime(30 * 60 * 1000);
    await expect(resolveImpersonation(admin, token)).rejects.toMatchObject({ status: 403 });
  });

  it('disallows non-admin initiators and admin targets', async () => {
    await expect(startImpersonation(target, 'user-2')).rejects.toMatchObject({ status: 403 });
    vi.spyOn(User, 'findOne').mockResolvedValue({ ...target, role: 'admin' });
    await expect(startImpersonation(admin, target.id)).rejects.toMatchObject({ status: 404 });
  });
});
