import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { sendAssessmentStartEmail, sendAssessmentCompletionEmail, runScheduledAssessmentNotifications } from '../src/services/assessmentNotification.service.js';
import { createSendReport } from '../src/services/reportEmail.service.js';

const originalSecret = env.JWT_SECRET;
afterEach(() => { env.JWT_SECRET = originalSecret; });

function query(value) {
  return { lean: vi.fn().mockResolvedValue(value), sort() { return this; } };
}

function fixture(key, state) {
  env.JWT_SECRET = 'notification-tests-only-secret-at-least-32-characters';
  const assessment = {
    id: 'assessment-1', customer_id: 'customer-1', global_score: 3.4,
    public_access_expires_at: new Date(Date.now() + 3600000)
  };
  const deps = {
    Assessment: {
      findOne: vi.fn(() => query(assessment)),
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
      findOneAndUpdate: vi.fn()
    },
    Customer: { findOne: vi.fn(() => query({ id: 'customer-1', name: 'Ana', company: 'ACME', email: 'ana@example.com', language: 'pt' })) },
    User: { findOne: vi.fn(() => query({ full_name: 'Gestor', email: 'gestor@example.com' })) },
    Report: { findOne: vi.fn(() => query({ id: 'report-1' })) },
    NotificationTemplate: { findOne: vi.fn(({ key: requested }) => query(requested !== key
      ? { key: requested, is_active: false }
      : state === 'missing' ? null : {
        key, is_active: state === 'active', subject_pt: 'Modelo ativo', body_pt: '<p>Mensagem personalizada</p>'
      })) },
    email: { sendEmail: vi.fn().mockResolvedValue({ id: 'email-1', provider: 'resend' }) }
  };
  // Honor the claim filter so a released record can reveal an accidental loop.
  let claims = 0;
  deps.Assessment.findOneAndUpdate.mockImplementation((filter) => {
    if (++claims > 3) throw new Error('Repeated claim: scheduler did not terminate');
    if (filter.id?.$nin?.includes(assessment.id)) return query(null);
    if (deps.Assessment.updateOne.mock.calls.some(([, update]) => update.$set?.reminder_sent_at || update.$set?.presentation_alert_sent_at)) return query(null);
    return query(assessment);
  });
  return deps;
}

async function execute(key, deps) {
  if (key === 'assessment_started') return sendAssessmentStartEmail('assessment-1', 'test-token', deps);
  if (key === 'completion') return sendAssessmentCompletionEmail('assessment-1', deps);
  if (key === 'report_ready') return createSendReport(deps)({ assessmentId: 'assessment-1' }, { actor: { role: 'admin' } });
  return runScheduledAssessmentNotifications(deps);
}

describe('notification activation policy', () => {
  for (const key of ['assessment_started', 'completion', 'incomplete_reminder', 'presentation_scheduling', 'report_ready']) {
    it(`${key}: inactive blocks delivery and sent timestamps`, async () => {
      const deps = fixture(key, 'inactive');
      const result = await execute(key, deps);
      expect(deps.NotificationTemplate.findOne).toHaveBeenCalledWith({ key });
      expect(deps.email.sendEmail).not.toHaveBeenCalled();
      expect(deps.Assessment.updateOne).not.toHaveBeenCalled();
      expect(deps.Assessment.findOneAndUpdate).not.toHaveBeenCalled();
      if (key === 'incomplete_reminder' || key === 'presentation_scheduling') {
        expect(result[key === 'incomplete_reminder' ? 'reminder' : 'presentation'].reason).toBe('notification_disabled');
      } else expect(result).toEqual({ skipped: true, reason: 'notification_disabled' });
    });

    for (const state of ['active', 'missing']) {
      it(`${key}: ${state} permits delivery`, async () => {
        const deps = fixture(key, state);
        await execute(key, deps);
        expect(deps.email.sendEmail).toHaveBeenCalledTimes(1);
        expect(deps.Assessment.updateOne).toHaveBeenCalled();
        if (state === 'active') expect(deps.email.sendEmail.mock.calls[0][0].subject).toBe('Modelo ativo');
        else expect(deps.email.sendEmail.mock.calls[0][0].subject).not.toBe('Modelo ativo');
      });
    }
  }

  it('does not repeatedly claim skipped assessments when a template becomes inactive mid-run', async () => {
    const deps = fixture('incomplete_reminder', 'active');
    let reminderReads = 0;
    deps.NotificationTemplate.findOne.mockImplementation(({ key }) => query({
      key, is_active: key === 'incomplete_reminder' && ++reminderReads === 1
    }));
    const result = await runScheduledAssessmentNotifications(deps);
    expect(result.reminder).toEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(deps.email.sendEmail).not.toHaveBeenCalled();
    expect(deps.Assessment.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(deps.Assessment.updateOne).toHaveBeenCalledWith(
      expect.anything(), { $set: { reminder_sending_at: null } }
    );
  });
});
