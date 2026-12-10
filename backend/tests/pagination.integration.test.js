import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { ArchivedFile, Assessment, AuditLog, Customer, LlmAuditLog, Question } from '../src/models/index.js';
import { listCustomerPage } from '../src/services/customerList.service.js';
import { listManagementPage } from '../src/services/managementPage.service.js';
import { getDashboard } from '../src/services/dashboard.service.js';
import { deleteCustomerCascade } from '../src/services/customerDeletion.service.js';
import * as storage from '../src/services/objectStorage.service.js';

const uri = process.env.PAGINATION_TEST_MONGO_URI;
const admin = { id: 'admin', role: 'admin' };
describe.skipIf(!uri)('pagination against isolated MongoDB', () => {
  beforeAll(async () => {
    const parsed = new URL(uri);
    if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) || parsed.pathname !== '/oramix_pagination_test') {
      throw new Error('Integration tests require the local oramix_pagination_test database');
    }
    await mongoose.connect(uri);
    await Customer.collection.insertMany(Array.from({ length: 120 }, (_, i) => ({ id: `c${i}`, name: `Customer ${i}`, company: 'Company', email: `c${i}@test.invalid`, account_manager_id: i < 60 ? 'manager' : 'other', created_date: new Date(i * 1000), qr_token: 'secret' })));
    await Assessment.collection.insertMany(Array.from({ length: 120 }, (_, i) => ({ id: `a${i}`, customer_id: `c${i}`, assessment_type: 'main', status: i < 100 ? 'completed' : 'in_progress', global_score: 4, created_date: new Date(i * 1000), completed_at: new Date(i * 1000), public_access_token_hash: 'secret' })));
    await Question.collection.insertMany(Array.from({ length: 120 }, (_, i) => ({ id: `q${i}`, pillar_code: 'security', code: `q${i}`, order: i, text_pt: 'Test' })));
    await AuditLog.collection.insertMany(Array.from({ length: 120 }, (_, i) => ({ id: `log${i}`, action: i < 80 ? 'test.one' : 'test.two', user_email: 'user@test.invalid', metadata: { reason: i === 0 ? 'specific reason' : 'other' }, created_date: new Date(i * 1000) })));
    await LlmAuditLog.collection.insertMany(Array.from({ length: 120 }, (_, i) => ({ id: `ai${i}`, status: i < 20 ? 'error' : 'success', duration_ms: 10, estimated_cost_usd: 0.1, created_date: new Date(i * 1000) })));
  });
  afterAll(async () => { if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

  it('paginates filtered customers with access restrictions and no tokens', async () => {
    const first = await listCustomerPage({ user: admin, page: 1, pageSize: 50, status: 'completed' });
    const second = await listCustomerPage({ user: admin, page: 2, pageSize: 50, status: 'completed' });
    expect(first.total).toBe(100);
    expect(new Set([...first.records, ...second.records].map(item => item.id)).size).toBe(100);
    expect(first.records[0]).not.toHaveProperty('qr_token');
    expect(first.records[0].assessments[0]).not.toHaveProperty('public_access_token_hash');
    expect((await listCustomerPage({ user: { id: 'manager', role: 'account_manager' }, pageSize: 25 })).total).toBe(60);
  });

  it('returns accurate dashboard totals over all pages and respects ownership', async () => {
    const result = await getDashboard({ user: admin, page: 2, pageSize: 20 });
    expect(result).toMatchObject({ customerCount: 120, completedCount: 100, inProgressCount: 20, scoreSum: 400 });
    expect(result.completed).toHaveLength(20);
    expect((await getDashboard({ user: admin, pageSize: 40 })).completed).toHaveLength(40);
    expect((await getDashboard({ user: admin, pageSize: 80 })).completed).toHaveLength(80);
    expect(result.distribution.reduce((sum, item) => sum + item.count, 0)).toBe(100);
    expect((await getDashboard({ user: { id: 'manager', role: 'account_manager' } })).completedCount).toBe(60);
  });

  it('paginates questions and audits and computes AI totals globally', async () => {
    expect(await listManagementPage({ user: admin, kind: 'questions', pillarCode: 'security', page: 3, pageSize: 50 })).toMatchObject({ total: 120, records: expect.arrayContaining([{ id: 'q100', pillar_code: 'security', code: 'q100', order: 100, text_pt: 'Test', _id: expect.anything() }]) });
    expect((await listManagementPage({ user: admin, kind: 'audit', action: 'test.one', pageSize: 25 })).total).toBe(80);
    expect((await listManagementPage({ user: admin, kind: 'audit', search: 'specific reason', pageSize: 25 })).total).toBe(1);
    const ai = await listManagementPage({ user: admin, kind: 'aiAudit', pageSize: 25 });
    expect(ai.records).toHaveLength(25);
    expect(ai.summary).toMatchObject({ calls: 120, errors: 20, duration: 1200 });
    expect(ai.summary.cost).toBeCloseTo(12);
  });
  it('deletes an archived object and associated records before its customer', async () => {
    await ArchivedFile.collection.insertOne({ id: 'file', customer_id: 'c0', assessment_id: 'a0', object_key: 'archive.pptx' });
    const removeObject = vi.spyOn(storage, 'deleteArchivedExport').mockResolvedValue();
    try {
      const result = await deleteCustomerCascade({ customerId: 'c0', confirmation: 'Company', reason: 'Duplicated test record' });
      expect(result.deleted).toMatchObject({ customer: 1, assessments: 1, archivedFiles: 1 });
      expect(removeObject).toHaveBeenCalledWith('archive.pptx');
      expect(await ArchivedFile.countDocuments({ customer_id: 'c0' })).toBe(0);
      expect(await Assessment.countDocuments({ customer_id: 'c0' })).toBe(0);
      expect(await Customer.countDocuments({ id: 'c0' })).toBe(0);
    } finally { removeObject.mockRestore(); }
  });
});
