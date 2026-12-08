import crypto from 'node:crypto';
import fs from 'node:fs';
import nodemailer from 'nodemailer';
import path from 'node:path';

export interface EmailSendPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type EmailSenderFn = (payload: EmailSendPayload) => Promise<void>;

export interface EmailTransportConfig {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  from: string | null;
  resendApiKey?: string;
  smtp?: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
  };
}

let pooledSmtpTransport:
  | { key: string; transporter: ReturnType<typeof nodemailer.createTransport> }
  | null = null;

export function generateSecureTempPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  while (chars.length < length) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function resolveEmailTransportConfig(): EmailTransportConfig {
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  const smtpHost = process.env.SMTP_HOST?.trim() || '';
  const smtpPort = Number(process.env.SMTP_PORT?.trim() || '465') || 465;
  const smtpUser = process.env.SMTP_USER?.trim() || '';
  const smtpPass = process.env.SMTP_PASS?.trim() || '';
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser || '';

  if (resendKey) {
    return {
      configured: true,
      provider: 'resend',
      from: smtpFrom || 'Lumad Lingua <onboarding@resend.dev>',
      resendApiKey: resendKey,
    };
  }
  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      from: smtpFrom || smtpUser,
      smtp: {
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        user: smtpUser,
        pass: smtpPass,
      },
    };
  }
  return {
    configured: false,
    provider: 'none',
    from: null,
  };
}

export function createDefaultEmailSender(): EmailSenderFn | null {
  const cfg = resolveEmailTransportConfig();
  if (!cfg.configured || !cfg.from) return null;

  return async (payload: EmailSendPayload) => {
    if (cfg.provider === 'resend' && cfg.resendApiKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.from,
          to: [payload.to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(
          `Resend email failed (${res.status})${errText ? `: ${errText.slice(0, 180)}` : ''}`
        );
      }
      return;
    }

    if (cfg.provider === 'smtp' && cfg.smtp) {
      const cacheKey = `${cfg.smtp.host}:${cfg.smtp.port}:${cfg.smtp.secure}:${cfg.smtp.user}`;
      const cached = pooledSmtpTransport;
      const transporter =
        cached && cached.key === cacheKey
          ? cached.transporter
          : (() => {
              if (cached) {
                try {
                  cached.transporter.close();
                } catch {
                  // Ignore cleanup error
                }
              }
              const nextTransporter = nodemailer.createTransport({
                pool: true,
                maxConnections: 3,
                host: cfg.smtp.host,
                port: cfg.smtp.port,
                secure: cfg.smtp.secure,
                auth: {
                  user: cfg.smtp.user,
                  pass: cfg.smtp.pass,
                },
              });
              pooledSmtpTransport = { key: cacheKey, transporter: nextTransporter };
              return nextTransporter;
            })();
      const logoPath = path.resolve(
        process.cwd(),
        'public',
        'assets',
        'aistudio',
        'Untitled_Design__4__64ed2115.png'
      );
      const attachments =
        payload.html.includes('cid:lumad-lingua-logo') && fs.existsSync(logoPath)
          ? [
              {
                filename: 'lumad-lingua-logo.png',
                path: logoPath,
                cid: 'lumad-lingua-logo',
              },
            ]
          : [];

      await transporter.sendMail({
        from: cfg.from ?? undefined,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        attachments,
      });
    }
  };
}
