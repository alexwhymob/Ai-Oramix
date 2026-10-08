import { env } from '../../config/env.js';
import { readFile } from 'node:fs/promises';
import { withSpan } from '../../telemetry/tracing.js';
import { sendEmailWithResend } from './resend.provider.js';

export async function sendEmail(options) {
  const provider = createEmailProviderClient();
  return provider.sendEmail(options);
}

export function createEmailProviderClient(runtimeEnv = env) {
  switch (runtimeEnv.EMAIL_PROVIDER) {
    case 'resend':
      return createResendClient(runtimeEnv);
    case 'smtp': {
      const error = new Error('SMTP email provider is not implemented yet');
      error.code = 'email_provider_not_supported';
      error.status = 501;
      throw error;
    }
    default: {
      const error = new Error(`Unknown email provider: ${runtimeEnv.EMAIL_PROVIDER}`);
      error.code = 'unknown_email_provider';
      error.status = 500;
      throw error;
    }
  }
}

function createResendClient(runtimeEnv) {
  if (!runtimeEnv.RESEND_API_KEY) {
    const error = new Error('RESEND_API_KEY is required when EMAIL_PROVIDER=resend');
    error.code = 'missing_resend_api_key';
    error.status = 500;
    throw error;
  }

  return {
    sendEmail: async (options) => {
      const attachments = [...(options.attachments || [])];
      if (options.html?.includes('cid:oramix-email-divider') &&
          !attachments.some(attachment => attachment.content_id === 'oramix-email-divider')) {
        const image = await withSpan('email.load_inline_image', {},
          () => readFile(new URL('../../assets/email-divider.png', import.meta.url)));
        attachments.push({
          filename: 'email-divider.png',
          content: image.toString('base64'),
          content_type: 'image/png',
          content_id: 'oramix-email-divider'
        });
      }
      return withSpan('email.deliver', {
        'app.email.provider': 'resend',
        'app.email.attachments.count': attachments.length,
        'app.email.html': Boolean(options.html)
      }, () => sendEmailWithResend({
        apiKey: runtimeEnv.RESEND_API_KEY,
        from: runtimeEnv.EMAIL_FROM,
        ...options,
        attachments
      }));
    }
  };
}
