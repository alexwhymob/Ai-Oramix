import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArchivedFile, Assessment, Customer } from '../src/models/index.js';
import { deleteCustomerCascade, validateDeletionRequest } from '../src/services/customerDeletion.service.js';
import * as storage from '../src/services/objectStorage.service.js';

afterEach(() => vi.restoreAllMocks());

describe('customer deletion validation', () => {
  it('requires an id, confirmation and a meaningful reason before accessing the database', () => {
    expect(() => validateDeletionRequest({})).toThrow(/customerId/);
    expect(() => validateDeletionRequest({ customerId: 'customer-1', reason: 'Duplicate record' })).toThrow(/company name/);
    expect(() => validateDeletionRequest({ customerId: 'customer-1', confirmation: 'ACME', reason: 'short' })).toThrow(/reason/);
  });

  it('accepts a confirmed request with a bounded reason', () => {
    expect(() => validateDeletionRequest({
      customerId: 'customer-1',
      confirmation: 'ACME',
      reason: 'Duplicate customer created during testing'
    })).not.toThrow();
  });
});

it('retains the archived record and customer if object deletion fails', async () => {
  vi.spyOn(Customer, 'findOne').mockReturnValue({ lean: async () => ({ company: 'ACME' }) });
  vi.spyOn(Assessment, 'find').mockReturnValue({ select: () => ({ lean: async () => [] }) });
  vi.spyOn(ArchivedFile, 'find').mockReturnValue({ lean: async () => [{ _id: 'file', object_key: 'archive.pptx' }] });
  vi.spyOn(storage, 'deleteArchivedExport').mockRejectedValue(new Error('storage unavailable'));
  const removeRecord = vi.spyOn(ArchivedFile, 'deleteOne');
  const removeCustomer = vi.spyOn(Customer, 'deleteOne');
  await expect(deleteCustomerCascade({ customerId: 'customer', confirmation: 'ACME', reason: 'Duplicate customer' })).rejects.toMatchObject({ cascadeFailure: { stage: 'archived_files_delete' } });
  expect(removeRecord).not.toHaveBeenCalled();
  expect(removeCustomer).not.toHaveBeenCalled();
});
