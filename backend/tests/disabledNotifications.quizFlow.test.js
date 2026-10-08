import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/email/emailClient.js', () => ({ sendEmail: vi.fn() }));
vi.mock('../src/services/pushNotification.service.js', () => ({ notifyAssessmentSubmitted: vi.fn().mockResolvedValue({ skipped: true }) }));
vi.mock('../src/services/subAssessment.service.js', () => ({ createDataSubAssessment: vi.fn().mockResolvedValue({ skipped: true }) }));
vi.mock('../src/services/auditLog.service.js', () => ({ writeAuditLog: vi.fn().mockResolvedValue(undefined) }));

import { invokeFunction } from '../src/controllers/functions.controller.js';
import { Assessment, AssessmentAnswer, Customer, NotificationTemplate, User } from '../src/models/index.js';
import { sendEmail } from '../src/services/email/emailClient.js';
import { env } from '../src/config/env.js';

const originalSecret = env.JWT_SECRET;
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); env.JWT_SECRET = originalSecret; });

function query(value) {
  return { lean: vi.fn().mockResolvedValue(value), select() { return this; }, sort() { return this; } };
}

describe('public quiz with inactive email templates', () => {
  it('creates the lead, loads the form, saves answers and completes the assessment without sending email', async () => {
    env.JWT_SECRET = 'quiz-flow-tests-only-secret-at-least-32-characters';
    let customer;
    let assessment;
    const answers = new Map();
    const createCustomer = vi.spyOn(Customer, 'create').mockImplementation(async (data) => {
      customer = { ...data, id: 'customer-1' };
      return customer;
    });
    vi.spyOn(Assessment, 'create').mockImplementation(async (data) => {
      assessment = { ...data, id: 'assessment-1' };
      return assessment;
    });
    vi.spyOn(Customer, 'findOne').mockImplementation(() => query(customer));
    vi.spyOn(Assessment, 'findOne').mockImplementation(() => query(assessment));
    const updateAssessment = vi.spyOn(Assessment, 'updateOne').mockImplementation(async (_, update) => {
      Object.assign(assessment, update.$set);
      return { modifiedCount: 1 };
    });
    vi.spyOn(Assessment, 'findOneAndUpdate').mockImplementation(async (_, update) => {
      Object.assign(assessment, update);
      return assessment;
    });
    vi.spyOn(AssessmentAnswer, 'updateOne').mockImplementation(async (_, update) => {
      answers.set(update.$set.question_id, update.$set);
      return { modifiedCount: 1 };
    });
    vi.spyOn(AssessmentAnswer, 'find').mockImplementation(() => query([...answers.values()]));
    vi.spyOn(User, 'findOne').mockImplementation(() => query(null));
    const templates = vi.spyOn(NotificationTemplate, 'findOne').mockImplementation(({ key }) => query({ key, is_active: false }));

    async function invoke(body) {
      const response = { json: vi.fn() };
      const next = vi.fn();
      await invokeFunction({ params: { functionName: 'quizSession' }, body, headers: {} }, response, next);
      expect(next).not.toHaveBeenCalled();
      expect(response.json).toHaveBeenCalledTimes(1);
      return response.json.mock.calls[0][0];
    }

    const registered = await invoke({ action: 'registerCustomer', form: {
      name: 'Ana', email: 'ana@example.com', company: 'ACME', role: 'CEO', data_consent: true
    } });
    expect(createCustomer).toHaveBeenCalledTimes(1);
    expect(customer.registered_by).toBe('self');
    expect(registered.assessmentId).toBe(assessment.id);
    expect(registered.accessToken).toEqual(expect.any(String));
    expect(assessment.public_access_token_hash).toBeTruthy();
    expect(templates).toHaveBeenCalledWith({ key: 'assessment_started' });

    const loaded = await invoke({ action: 'load', token: registered.accessToken });
    expect(loaded.customer.id).toBe(customer.id);
    expect(loaded.assessment.id).toBe(assessment.id);

    const payload = { assessmentId: assessment.id, accessToken: registered.accessToken, answers: [{ question_id: 'question-1', value: 3 }] };
    const saved = await invoke({ action: 'saveDraft', ...payload });
    expect(saved).toEqual({ success: true, saved: 1 });
    expect(answers.get('question-1').assessment_id).toBe(assessment.id);

    const submitted = await invoke({ action: 'submit', ...payload, globalScore: 3, maturityLevel: 3, pillarScores: [] });
    expect(submitted.success).toBe(true);
    expect(submitted.resultToken).toEqual(expect.any(String));
    expect(assessment.status).toBe('completed');
    expect(templates).toHaveBeenCalledWith({ key: 'completion' });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(assessment.start_email_sent_at).toBeUndefined();
    expect(assessment.completion_email_sent_at).toBeUndefined();
    for (const [, update] of updateAssessment.mock.calls) {
      expect(update.$set).not.toHaveProperty('start_email_sent_at');
      expect(update.$set).not.toHaveProperty('completion_email_sent_at');
    }
  });
});
