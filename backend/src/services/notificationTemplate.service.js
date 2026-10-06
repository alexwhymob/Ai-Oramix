import { NotificationTemplate } from '../models/index.js';
import { getMaturityLabel } from './reportGeneration.service.js';

const DEFAULT_NOTIFICATION_TEMPLATES = [
  {
    key: 'report_ready',
    name: 'Report Ready',
    description: 'Sent when the final report is ready for the customer.',
    trigger_type: 'report_ready',
    target: 'customer',
    subject_pt: 'O seu Relatório de Maturidade em IA está pronto - {{company}}',
    subject_en: 'Your AI Readiness Report is ready - {{company}}',
    body_pt: [
      '<p>Caro/a {{customer_name}},</p>',
      '<p>O seu Relatório de Maturidade em IA está pronto.</p>',
      '<p><strong>Score Global:</strong> {{global_score}}/5.0<br /><strong>Nível de Maturidade:</strong> {{maturity_label}}</p>',
      '<p>{{app_access_line}}</p>',
      '<p>Com os melhores cumprimentos,<br />Equipa Oramix</p>'
    ].join(''),
    body_en: [
      '<p>Dear {{customer_name}},</p>',
      '<p>Your AI Readiness Report is ready.</p>',
      '<p><strong>Global Score:</strong> {{global_score}}/5.0<br /><strong>Maturity Level:</strong> {{maturity_label}}</p>',
      '<p>{{app_access_line}}</p>',
      '<p>Best regards,<br />Oramix Team</p>'
    ].join(''),
    from_email: 'Oramix Assessment Platform <aireadiness@oramix.pt>',
    is_active: true,
    order: 1
  },
  {
    key: 'completion',
    name: 'Assessment Completed',
    description: 'Template placeholder for completion confirmations.',
    trigger_type: 'immediate',
    target: 'customer',
    subject_pt: 'Recebemos a sua avaliação - {{company}}',
    subject_en: 'We received your assessment - {{company}}',
    body_pt: '<p>Olá {{customer_name}}, recebemos a sua avaliação. Em breve entraremos em contacto.</p>',
    body_en: '<p>Hello {{customer_name}}, we received your assessment. We will contact you shortly.</p>',
    from_email: 'Oramix Assessment Platform <aireadiness@oramix.pt>',
    is_active: true,
    order: 2
  },
  {
    key: 'assessment_started',
    name: 'Assessment Access Link',
    description: 'Sent when a lead starts an assessment, with a 48-hour access link.',
    trigger_type: 'immediate',
    target: 'customer',
    subject_pt: 'O seu acesso à avaliação - {{company}}',
    subject_en: 'Your assessment access - {{company}}',
    body_pt: '<p>Olá {{customer_name}},</p><p>Pode iniciar ou retomar a sua avaliação para {{company}} aqui: <a href="{{quiz_link}}">abrir avaliação</a>.</p><p>Por motivos de segurança, este link expira em <strong>{{access_expires_at}}</strong>. As suas respostas ficam guardadas enquanto o acesso estiver ativo.</p><p>Se o link expirar, contacte o seu account manager para receber um novo acesso.</p><p>Equipa Oramix</p>',
    body_en: '<p>Hello {{customer_name}},</p><p>You can start or resume your assessment for {{company}} here: <a href="{{quiz_link}}">open assessment</a>.</p><p>For security, this link expires on <strong>{{access_expires_at}}</strong>. Your responses are saved while access is active.</p><p>If the link expires, please contact your account manager to receive a new one.</p><p>Oramix Team</p>',
    from_email: 'Oramix Assessment Platform <aireadiness@oramix.pt>',
    is_active: true,
    order: 3
  },
  {
    key: 'incomplete_reminder',
    name: 'Incomplete Assessment Reminder',
    description: 'Sent 24 hours after an assessment was started but not completed.',
    trigger_type: 'scheduled_24h',
    target: 'customer',
    subject_pt: 'Conclua a sua avaliação de maturidade - {{company}}',
    subject_en: 'Complete your maturity assessment - {{company}}',
    body_pt: '<p>Olá {{customer_name}},</p><p>A sua avaliação para {{company}} ficou por concluir. Pode retomá-la aqui: <a href="{{quiz_link}}">continuar avaliação</a>.</p><p>O acesso expira em <strong>{{access_expires_at}}</strong>.</p><p>Equipa Oramix</p>',
    body_en: '<p>Hello {{customer_name}},</p><p>Your assessment for {{company}} is still incomplete. You can continue it here: <a href="{{quiz_link}}">continue assessment</a>.</p><p>Access expires on <strong>{{access_expires_at}}</strong>.</p><p>Oramix Team</p>',
    from_email: 'Oramix Assessment Platform <aireadiness@oramix.pt>',
    is_active: true,
    order: 3
  },
  {
    key: 'presentation_scheduling',
    name: 'Presentation Scheduling Alert',
    description: 'Sent to the account manager 96 hours after a report is sent.',
    trigger_type: 'scheduled_96h',
    target: 'account_manager',
    subject_pt: 'Agendar apresentação do relatório - {{company}}',
    subject_en: 'Schedule report presentation - {{company}}',
    body_pt: '<p>Olá {{am_name}},</p><p>O relatório de maturidade de {{company}} foi enviado há 96 horas. Contacte {{customer_name}} para agendar a apresentação.</p><p>{{booking_url}}</p>',
    body_en: '<p>Hello {{am_name}},</p><p>{{company}}\'s maturity report was sent 96 hours ago. Please contact {{customer_name}} to schedule the presentation.</p><p>{{booking_url}}</p>',
    from_email: 'Oramix Assessment Platform <aireadiness@oramix.pt>',
    is_active: true,
    order: 4
  }
];

export const ensureDefaultNotificationTemplates = createEnsureDefaultNotificationTemplates();

export function createEnsureDefaultNotificationTemplates(deps = {}) {
  const models = {
    NotificationTemplate: deps.NotificationTemplate || NotificationTemplate
  };

  return async function runEnsureDefaultNotificationTemplates() {
    for (const template of DEFAULT_NOTIFICATION_TEMPLATES) {
      await models.NotificationTemplate.updateOne(
        { key: template.key },
        { $setOnInsert: template },
        { upsert: true, runValidators: true }
      );
    }

    // Upgrade only the untouched legacy default. Custom reminder copy is never
    // overwritten, but the stock template must disclose the access expiry.
    const reminder = DEFAULT_NOTIFICATION_TEMPLATES.find((template) => template.key === 'incomplete_reminder');
    await models.NotificationTemplate.updateOne(
      {
        key: 'incomplete_reminder',
        body_pt: '<p>Ola {{customer_name}},</p><p>A sua avaliacao para {{company}} ficou por concluir. Pode retoma-la aqui: <a href="{{quiz_link}}">continuar avaliacao</a>.</p><p>Equipa Oramix</p>'
      },
      { $set: { body_pt: reminder.body_pt, body_en: reminder.body_en } }
    );
  };
}

export async function resolveNotificationTemplate(key) {
  return NotificationTemplate.findOne({ key, is_active: true }).lean();
}

export function buildTemplateVariables({ assessment, customer, assessmentTemplate = null, appUrl = null }) {
  const language = customer?.language === 'en' ? 'en' : 'pt';
  const isPt = language === 'pt';
  const assessmentTemplateName = isPt
    ? (assessmentTemplate?.name_pt || assessmentTemplate?.name_en || '')
    : (assessmentTemplate?.name_en || assessmentTemplate?.name_pt || '');

  return {
    customer_name: customer?.name || customer?.email || 'Customer',
    company: customer?.company || 'Oramix',
    assessment_template_name: assessmentTemplateName,
    global_score: formatScore(assessment?.global_score),
    maturity_label: getMaturityLabel(assessment?.global_score, language),
    booking_url: appUrl || '',
    quiz_link: appUrl || '',
    app_access_line: appUrl
      ? (isPt ? `Pode aceder à ferramenta aqui: ${appUrl}` : `You can access the tool here: ${appUrl}`)
      : (isPt
        ? 'Entre em contacto com a equipa Oramix para aceder ao relatório completo.'
        : 'Please contact the Oramix team to access the full report.')
  };
}

export function buildTemplateVariablesWithMaturity({ assessment, customer, assessmentTemplate = null, appUrl = null, maturityLabel = null }) {
  return {
    ...buildTemplateVariables({ assessment, customer, assessmentTemplate, appUrl }),
    maturity_label: maturityLabel || getMaturityLabel(assessment?.global_score, customer?.language === 'en' ? 'en' : 'pt')
  };
}

export function renderNotificationTemplate(template, variables = {}, language = 'pt') {
  const isPt = language !== 'en';
  const subject = interpolateTemplate(isPt ? template.subject_pt : (template.subject_en || template.subject_pt), variables);
  const bodyHtml = interpolateTemplate(isPt ? template.body_pt : (template.body_en || template.body_pt), variables);
  const html = buildEmailHtml(bodyHtml, language);
  const text = htmlToText(bodyHtml);

  return {
    subject,
    html,
    text,
    from_email: template.from_email || null
  };
}

export function buildEmailHtml(bodyHtml, language = 'pt') {
  const subtitle = language === 'pt' ? 'Diagnóstico de Maturidade em IA' : 'AI Maturity Assessment';

  return `<!DOCTYPE html>
<html lang="${language === 'en' ? 'en' : 'pt'}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Oramix Assessment Platform</title>
  </head>
  <body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background:#eef1f5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f5;padding:24px 0;">
      <tr><td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
          <tr><td colspan="2" bgcolor="#005096" style="padding:32px 40px;text-align:center;">
            <div style="font-size:22px;font-weight:bold;color:#ffffff;">Oramix Assessment Platform</div>
            <div style="font-size:13px;color:#ffffff;opacity:0.9;margin-top:4px;">${subtitle}</div>
          </td></tr>
          <tr><td colspan="2" style="padding:36px 40px;color:#2c3e50;font-size:13px;line-height:1.6;">${bodyHtml}</td></tr>
          <tr><td colspan="2"><img src="https://content.app-us1.com/cdn-cgi/image/fit=scale-down,format=auto,onerror=redirect,width=650,dpr=2/kLEJ7/2024/01/24/c0eba879-a05b-457e-b933-d9834bb7dcf7.png?r=56239036" width="600" style="width:600px;max-width:100%;display:block;outline:none;border:0" alt="Oramix" /></td></tr>
          <tr>
            <td style="line-height:1.1;vertical-align:top;width:300px;padding:16px 20px;">
              <div style="line-height:1.2;font-size:12px;color:rgb(64,64,64);">
                <span><a href="tel:+351214239345">+351 214 239 345</a></span><br />
                <span><a href="mailto:marketing@oramix.pt" style="color:rgb(4,95,180);">marketing@oramix.pt</a></span><br />
                <span><a href="https://www.oramix.pt" style="color:rgb(4,95,180);">www.oramix.pt</a></span>
              </div>
            </td>
            <td align="right" style="line-height:1.1;vertical-align:top;width:300px;padding:16px 20px;">
              <a href="https://www.oramix.pt"><img src="https://content.app-us1.com/cdn-cgi/image/fit=scale-down,format=auto,onerror=redirect,width=650,dpr=2/kLEJ7/2021/11/24/1fff96ef-c815-4fa9-8607-5e661074d02a.png?r=1922683658" alt="Oramix" width="121" style="width:121px;max-width:100%;display:block;outline:none;border:0;margin-right:10px" /></a>
            </td>
          </tr>
          <tr style="background-color:rgb(0,85,147);"><td colspan="2" style="padding:12px 20px;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#fff;line-height:1.4;">
            <strong>Oramix - Sistemas de Informação, SA</strong><span style="color:rgb(255,153,0);">&nbsp;|&nbsp;</span><a href="https://www.oramix.pt/politica-privacidade/" style="color:#fff;"><u>Política de Privacidade</u></a>
            <div style="margin-top:10px;">Recebeu este email porque está registado na base de dados da Oramix. Os seus dados foram-nos fornecidos no âmbito da relação comercial estabelecida ou de comunicações prévias de marketing. De acordo com o RGPD, pode exercer os seus direitos através de <a href="mailto:rgpd@oramix.pt" style="color:#fff;"><u>rgpd@oramix.pt</u></a>.</div>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function interpolateTemplate(content, variables) {
  return String(content || '').replace(/\{\{(\w+)\}\}/g, (_match, key) => escapeHtml(variables[key] ?? ''));
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatScore(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) return '0.00';
  return Number(score).toFixed(2);
}
