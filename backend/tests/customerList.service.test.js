import { afterEach, describe, expect, it, vi } from 'vitest';
import { Customer } from '../src/models/index.js';
import { listCustomerPage } from '../src/services/customerList.service.js';

afterEach(() => vi.restoreAllMocks());

describe('customer pagination', () => {
  it('limits pages, escapes search and preserves account-manager access', async () => {
    const aggregate = vi.spyOn(Customer, 'aggregate').mockResolvedValue([{ records: [{ id: 'one' }], total: [{ value: 81 }] }]);
    const result = await listCustomerPage({ user: { role: 'account_manager', id: 'manager' }, page: 2, pageSize: 25, search: 'a.*', status: 'completed' });
    expect(result).toEqual({ records: [{ id: 'one' }], total: 81 });
    const pipeline = aggregate.mock.calls[0][0];
    expect(pipeline[0].$match.$and[0]).toEqual({ $or: [{ account_manager_id: 'manager' }, { created_by_id: 'manager' }] });
    expect(pipeline[0].$match.$and[1].$or[0].name.$regex).toBe('a\\.\\*');
    expect(pipeline.find(stage => stage.$lookup).$lookup.pipeline[0].$project).not.toHaveProperty('public_access_token_hash');
    expect(pipeline).toContainEqual({ $unset: 'qr_token' });
    expect(pipeline.at(-1).$facet.records).toEqual([{ $skip: 25 }, { $limit: 25 }]);
  });

  it('rejects unauthenticated access and invalid page sizes', async () => {
    await expect(listCustomerPage({ pageSize: 25 })).rejects.toMatchObject({ status: 401 });
    await expect(listCustomerPage({ user: { role: 'admin' }, pageSize: 1000 })).rejects.toMatchObject({ status: 400 });
  });
});
