import { describe, expect, it, vi } from 'vitest';
import { createEmailProviderClient } from '../src/services/email/emailClient.js';
import { sendEmailWithResend } from '../src/services/email/resend.provider.js';

describe('email client', () => {
  it('embeds the divider as a PNG attachment matching the HTML CID', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'inline-email' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const client = createEmailProviderClient({ EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'test-key', EMAIL_FROM: 'test@example.com' });
      await client.sendEmail({
        to: 'recipient@example.com',
        subject: 'Divider test',
        text: 'Test',
        html: '<img src="cid:oramix-email-divider" />',
        attachments: [{ filename: 'existing.txt', content: 'dGVzdA==' }]
      });
      const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(payload.html).toContain('cid:oramix-email-divider');
      expect(payload.attachments).toHaveLength(2);
      expect(payload.attachments[0].filename).toBe('existing.txt');
      const image = payload.attachments[1];
      expect(image.content_id).toBe('oramix-email-divider');
      expect(image.content_type).toBe('image/png');
      expect(Buffer.from(image.content, 'base64').subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('requires RESEND_API_KEY for the resend provider', () => {
    expect(() => createEmailProviderClient({
      EMAIL_PROVIDER: 'resend',
      EMAIL_FROM: 'Oramix <hello@example.com>'
    })).toThrow(/RESEND_API_KEY is required/);
  });

  it('rejects unsupported providers with a clear error', () => {
    expect(() => createEmailProviderClient({
      EMAIL_PROVIDER: 'smtp'
    })).toThrow(/SMTP email provider is not implemented yet/);
  });

  it('sends email through Resend API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: 'email-1'
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    }));

    vi.stubGlobal('fetch', fetchMock);

    const result = await sendEmailWithResend({
      apiKey: 'test-key',
      from: 'Oramix <hello@example.com>',
      to: 'customer@example.com',
      subject: 'Report ready',
      text: 'Hello'
    });

    expect(result).toEqual({ provider: 'resend', id: 'email-1' });
    expect(fetchMock).toHaveBeenCalledOnce();

    vi.unstubAllGlobals();
  });
});
