import {
  Assessment,
  AssessmentTemplate,
  Customer,
  NotificationTemplate,
  User
} from '../models/index.js';
import { env } from '../config/env.js';
import { withSpan } from '../telemetry/tracing.js';
import { sendEmail } from './email/emailClient.js';
import { getInputAccessLink, issueInputAccess } from './quizSession.service.js';
import {
  buildTemplateVariables,
  renderNotificationTemplate
} from './notificationTemplate.service.js';

const HOUR_MS = 60 * 60 * 1000;
const CLAIM_TIMEOUT_MS = 30 * 60 * 1000;

export function startAssessmentNotificationScheduler() {
  if (!env.SCHEDULER_ENABLED || env.NODE_ENV === 'test') return null;

  const run = () => {
    runScheduledAssessmentNotifications().catch((error) => {
      console.error('Scheduled assessment notifications failed:', error.message);
    });
  };

  run();
  const timer = setInterval(run, env.SCHEDULER_INTERVAL_MINUTES * 60 * 1000);
  timer.unref();
  return timer;
}

export async function sendAssessmentCompletionEmail(assessmentId, deps = {}) {
  const models = getModels(deps);
  const assessment = await models.Assessment.findOne({ id: assessmentId }).lean();
  if (!assessment || assessment.assessment_type === 'sub_assessment') return { skipped: true };
  if (assessment.completion_email_sent_at) return { skipped: true, reason: 'already_sent' };

  const customer = await models.Customer.findOne({ id: assessment.customer_id }).lean();
  if (!customer?.email) return { skipped: true, reason: 'customer_email_missing' };

  const message = await buildNotificationMessage({
    templateKey: 'completion',
    assessment,
    customer,
    models,
    variables: await buildVariables({ assessment, customer, models })
  });
  if (message.skipped) return message;
  const delivery = await getEmail(deps).sendEmail({
    to: customer.email,
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
    ...(message.from_email ? { from: message.from_email } : {})
  });

  await models.Assessment.updateOne(
    { id: assessment.id, completion_email_sent_at: null },
    { $set: { completion_email_sent_at: new Date() } }
  );
  return { success: true, to: customer.email, delivery };
}

export async function sendAssessmentStartEmail(assessmentId, accessToken, deps = {}) {
  const models = getModels(deps);
  const assessment = await models.Assessment.findOne({ id: assessmentId }).lean();
  if (!assessment || assessment.assessment_type === 'sub_assessment' || assessment.start_email_sent_at) return { skipped: true };
  const customer = await models.Customer.findOne({ id: assessment.customer_id }).lean();
  if (!customer?.email || !accessToken) return { skipped: true, reason: 'customer_email_or_access_missing' };

  const quizLink = `${env.FRONTEND_URL}/quiz#access=${encodeURIComponent(accessToken)}`;
  const message = await buildNotificationMessage({
    templateKey: 'assessment_started',
    assessment,
    customer,
    models,
    variables: await buildVariables({ assessment, customer, models, quizLink })
  });
  if (message.skipped) return message;
  const delivery = await deliverMessage({ to: customer.email, message, deps });
  await models.Assessment.updateOne(
    { id: assessment.id, start_email_sent_at: null },
    { $set: { start_email_sent_at: new Date() } }
  );
  return { success: true, to: customer.email, delivery };
}

export async function runScheduledAssessmentNotifications(deps = {}) {
  const reminder = await sendIncompleteAssessmentReminders(deps);
  const presentation = await sendPresentationSchedulingAlerts(deps);
  return { reminder, presentation };
}

async function sendIncompleteAssessmentReminders(deps) {
  const models = getModels(deps);
  if (await isNotificationDisabled(models, 'incomplete_reminder')) {
    return { sent: 0, skipped: 0, failed: 0, reason: 'notification_disabled' };
  }
  const cutoff = new Date(Date.now() - 24 * HOUR_MS);
  return processClaims({
    models,
    sentField: 'reminder_sent_at',
    sendingField: 'reminder_sending_at',
    filter: {
      status: 'in_progress',
      assessment_type: { $ne: 'sub_assessment' },
      started_at: { $lt: cutoff }
    },
    send: async (assessment) => {
      const customer = await models.Customer.findOne({ id: assessment.customer_id }).lean();
      if (!customer?.email) return { skipped: true };
      // New assessments use a signed token that can be recreated without
      // storing it. Legacy drafts receive one expiring token on their first
      // reminder, after which their old permanent QR token is rejected.
      const accessToken = getInputAccessLink(assessment) || await issueInputAccess(assessment.id);
      const quizLink = `${env.FRONTEND_URL}/quiz#access=${encodeURIComponent(accessToken)}`;
      const message = await buildNotificationMessage({
        templateKey: 'incomplete_reminder',
        assessment,
        customer,
        models,
        variables: await buildVariables({ assessment, customer, models, quizLink })
      });
      return deliverMessage({ to: customer.email, message, deps });
    }
  });
}

async function sendPresentationSchedulingAlerts(deps) {
  const models = getModels(deps);
  if (await isNotificationDisabled(models, 'presentation_scheduling')) {
    return { sent: 0, skipped: 0, failed: 0, reason: 'notification_disabled' };
  }
  const cutoff = new Date(Date.now() - 96 * HOUR_MS);
  return processClaims({
    models,
    sentField: 'presentation_alert_sent_at',
    sendingField: 'presentation_alert_sending_at',
    filter: {
      status: 'completed',
      assessment_type: { $ne: 'sub_assessment' },
      report_sent_at: { $lt: cutoff }
    },
    send: async (assessment) => {
      const customer = await models.Customer.findOne({ id: assessment.customer_id }).lean();
      if (!customer) return { skipped: true };
      const recipient = await resolveAccountManager({ customer, models });
      if (!recipient?.email) return { skipped: true };
      const message = await buildNotificationMessage({
        templateKey: 'presentation_scheduling',
        assessment,
        customer,
        models,
        variables: {
          ...(await buildVariables({ assessment, customer, models })),
          am_name: recipient.full_name || recipient.email,
          booking_url: recipient.booking_url || ''
        }
      });
      return deliverMessage({ to: recipient.email, message, deps });
    }
  });
}

async function processClaims({ models, sentField, sendingField, filter, send }) {
  const result = { sent: 0, skipped: 0, failed: 0 };
  const staleClaim = new Date(Date.now() - CLAIM_TIMEOUT_MS);
  // Each assessment is attempted at most once per run, including skips/errors.
  const attemptedIds = [];

  while (true) {
    const claimedAt = new Date();
    const assessment = await models.Assessment.findOneAndUpdate(
      {
        ...filter,
        ...(attemptedIds.length ? { id: { $nin: attemptedIds } } : {}),
        [sentField]: null,
        $or: [{ [sendingField]: null }, { [sendingField]: { $lt: staleClaim } }]
      },
      { $set: { [sendingField]: claimedAt } },
      { returnDocument: 'after' }
    ).lean();

    if (!assessment) break;
    attemptedIds.push(assessment.id);

    try {
      const delivery = await send(assessment);
      if (delivery?.skipped) {
        result.skipped += 1;
        await models.Assessment.updateOne({ id: assessment.id, [sendingField]: claimedAt }, { $set: { [sendingField]: null } });
        continue;
      }
      result.sent += 1;
      await models.Assessment.updateOne(
        { id: assessment.id, [sendingField]: claimedAt },
        { $set: { [sentField]: new Date(), [sendingField]: null } }
      );
    } catch (error) {
      result.failed += 1;
      console.error(`Unable to send ${sentField} for assessment ${assessment.id}:`, error.message);
      await models.Assessment.updateOne({ id: assessment.id, [sendingField]: claimedAt }, { $set: { [sendingField]: null } });
    }
  }

  return result;
}

async function buildNotificationMessage({ templateKey, assessment, customer, models, variables }) {
  const template = await withSpan('email.load_template', {},
    () => models.NotificationTemplate.findOne({ key: templateKey }).lean());
  if (template?.is_active === false) {
    return withSpan('email.skip', {
      'app.notification.key': templateKey,
      'app.notification.reason': 'notification_disabled'
    }, () => ({ skipped: true, reason: 'notification_disabled' }));
  }
  if (template) return withSpan('email.render_template', {},
    () => renderNotificationTemplate(template, variables, customer.language));

  return fallbackMessage({ templateKey, assessment, customer, variables });
}

async function isNotificationDisabled(models, templateKey) {
  return withSpan('email.check_enabled', { 'app.notification.key': templateKey }, async () => {
    const template = await models.NotificationTemplate.findOne({ key: templateKey }).lean();
    if (template?.is_active === false) {
      await withSpan('email.skip', {
        'app.notification.key': templateKey,
        'app.notification.reason': 'notification_disabled'
      }, () => undefined);
    }
    return template?.is_active === false;
  });
}

async function buildVariables({ assessment, customer, models, quizLink = null }) {
  const [accountManager, assessmentTemplate] = await Promise.all([
    resolveAccountManager({ customer, models }),
    assessment.assessment_template_id && models.AssessmentTemplate?.findOne
      ? models.AssessmentTemplate.findOne({ id: assessment.assessment_template_id }).lean()
      : null
  ]);
  const resolvedQuizLink = quizLink || '';
  return {
    ...buildTemplateVariables({ assessment, customer, assessmentTemplate, appUrl: resolvedQuizLink }),
    quiz_link: resolvedQuizLink,
    access_expires_at: assessment.public_access_expires_at
      ? new Intl.DateTimeFormat(customer.language === 'en' ? 'en-GB' : 'pt-PT', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(assessment.public_access_expires_at))
      : '',
    booking_url: accountManager?.booking_url || '',
    am_name: accountManager?.full_name || accountManager?.email || 'Account Manager'
  };
}

async function resolveAccountManager({ customer, models }) {
  if (customer.account_manager_id) {
    const manager = await models.User.findOne({ id: customer.account_manager_id, active: { $ne: false } }).lean();
    if (manager?.email) return manager;
  }
  return models.User.findOne({ role: 'admin', active: { $ne: false } }).sort({ created_date: 1 }).lean();
}

async function deliverMessage({ to, message, deps }) {
  if (message.skipped) return message;
  const delivery = await getEmail(deps).sendEmail({
    to,
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
    ...(message.from_email ? { from: message.from_email } : {})
  });
  return { success: true, delivery };
}

function fallbackMessage({ templateKey, customer, variables }) {
  const isPt = customer.language !== 'en';
  if (templateKey === 'completion') {
    return {
      subject: isPt ? `Recebemos a sua avaliação - ${customer.company}` : `We received your assessment - ${customer.company}`,
      text: isPt
        ? `Olá ${customer.name}, recebemos a sua avaliação. Em breve entraremos em contacto.`
        : `Hello ${customer.name}, we received your assessment. We will contact you shortly.`
    };
  }
  if (templateKey === 'incomplete_reminder') {
    return {
      subject: isPt ? `Conclua a sua avaliação - ${customer.company}` : `Complete your assessment - ${customer.company}`,
      text: isPt
        ? `Olá ${customer.name}, pode retomar a sua avaliação aqui: ${variables.quiz_link}`
        : `Hello ${customer.name}, you can continue your assessment here: ${variables.quiz_link}`
    };
  }
  if (templateKey === 'assessment_started') {
    return {
      subject: isPt ? `A sua avaliação está pronta para começar - ${customer.company}` : `Your assessment is ready to start - ${customer.company}`,
      text: isPt
        ? `Olá ${customer.name}, pode iniciar ou retomar a sua avaliação aqui: ${variables.quiz_link}. Este link expira em ${variables.access_expires_at}.`
        : `Hello ${customer.name}, you can start or resume your assessment here: ${variables.quiz_link}. This link expires on ${variables.access_expires_at}.`
    };
  }
  return {
    subject: isPt ? `Agendar apresentação - ${customer.company}` : `Schedule presentation - ${customer.company}`,
    text: isPt
      ? `O relatório de ${customer.company} foi enviado há 96 horas. Contacte ${customer.name} para agendar a apresentação.`
      : `${customer.company}'s report was sent 96 hours ago. Contact ${customer.name} to schedule the presentation.`
  };
}

function getModels(deps) {
  return {
    Assessment: deps.Assessment || Assessment,
    AssessmentTemplate: deps.AssessmentTemplate || AssessmentTemplate,
    Customer: deps.Customer || Customer,
    NotificationTemplate: deps.NotificationTemplate || NotificationTemplate,
    User: deps.User || User
  };
}

function getEmail(deps) {
  return deps.email || { sendEmail };
}
