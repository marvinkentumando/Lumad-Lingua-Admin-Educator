function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Fallback
  }
  return '#';
}

export interface BrandedEmailTemplate {
  subject: string;
  html: string;
  text: string;
}

interface BrandedEmailShellParams {
  subject: string;
  preheader: string;
  badgeLabel: string;
  heading: string;
  greeting: string;
  introText: string;
  detailRows?: Array<{ label: string; value: string }>;
  highlightCodeLabel?: string;
  highlightCodeValue?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  secondaryCtaLabel?: string;
  secondaryCtaUrl?: string;
  instructions: string[];
  expiryNotice?: string;
  logoSrc?: string;
}

function buildBrandedEmailShell(params: BrandedEmailShellParams): BrandedEmailTemplate {
  const safeLogoSrc =
    params.logoSrc && (params.logoSrc.startsWith('cid:') || params.logoSrc.startsWith('https://') || params.logoSrc.startsWith('http://'))
      ? params.logoSrc
      : '';
  const safeCtaUrl = params.ctaUrl ? sanitizeHttpUrl(params.ctaUrl) : '';
  const safeSecondaryCtaUrl = params.secondaryCtaUrl ? sanitizeHttpUrl(params.secondaryCtaUrl) : '';

  const detailsMarkup =
    params.detailRows && params.detailRows.length > 0
      ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 18px 0; border-collapse: collapse; background-color: #F6F4EC; border: 1px solid #E5DFCA; border-radius: 12px;">
          ${params.detailRows
            .map(
              (row) => `
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; color: #556455; font-weight: 700; border-bottom: 1px solid #EAE4D2; width: 38%;">${escapeHtml(row.label)}</td>
                  <td style="padding: 10px 16px; font-size: 13px; color: #1E2D1F; font-weight: 600; border-bottom: 1px solid #EAE4D2;">${escapeHtml(row.value)}</td>
                </tr>
              `
            )
            .join('')}
        </table>
      `
      : '';

  const codeMarkup = params.highlightCodeValue
    ? `
      <div style="margin: 20px 0; padding: 18px 20px; background-color: #16301A; border: 2px solid #D4A000; border-radius: 14px; text-align: center;">
        <div style="font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #F0C94A; margin-bottom: 8px;">
          ${escapeHtml(params.highlightCodeLabel || 'Temporary Password')}
        </div>
        <div style="font-family: 'Courier New', Courier, monospace; font-size: 20px; font-weight: 800; letter-spacing: 1.5px; color: #FFFFFF; word-break: break-all;">
          ${escapeHtml(params.highlightCodeValue)}
        </div>
      </div>
    `
    : '';

  const ctaMarkup =
    params.ctaLabel && safeCtaUrl && safeCtaUrl !== '#'
      ? `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px auto 14px;">
          <tr>
            <td align="center" style="border-radius: 12px; background-color: #1B3B20; border: 2px solid #D4A000;">
              <a href="${escapeHtml(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 13px 28px; font-family: Arial, Helvetica, sans-serif; font-size: 14px; font-weight: 700; color: #F7D86B; text-decoration: none;">
                ${escapeHtml(params.ctaLabel)}
              </a>
            </td>
          </tr>
        </table>
        <p style="margin: 0 0 18px; font-size: 12px; line-height: 1.5; color: #5A6B5C; word-break: break-all;">
          If the button does not work, copy and paste this link into your browser:<br />
          <a href="${escapeHtml(safeCtaUrl)}" style="color: #1B3B20; text-decoration: underline;">${escapeHtml(safeCtaUrl)}</a>
        </p>
      `
      : '';

  const secondaryCtaMarkup =
    params.secondaryCtaLabel && safeSecondaryCtaUrl && safeSecondaryCtaUrl !== '#'
      ? `
        <div style="margin: 16px 0 18px; padding: 14px 16px; background-color: #F6F4EC; border: 1px solid #D4C8A0; border-radius: 12px; text-align: center;">
          <p style="margin: 0 0 10px; font-size: 12px; font-weight: 700; color: #1B3B20;">
            Confirm your email address before or after first sign-in:
          </p>
          <a href="${escapeHtml(safeSecondaryCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 10px 22px; border-radius: 10px; background-color: #FDFCF9; border: 2px solid #1B3B20; font-family: Arial, Helvetica, sans-serif; font-size: 13px; font-weight: 700; color: #1B3B20; text-decoration: none;">
            ${escapeHtml(params.secondaryCtaLabel)}
          </a>
          <p style="margin: 10px 0 0; font-size: 11px; line-height: 1.4; color: #5A6B5C; word-break: break-all;">
            Verification link: <a href="${escapeHtml(safeSecondaryCtaUrl)}" style="color: #1B3B20; text-decoration: underline;">${escapeHtml(safeSecondaryCtaUrl)}</a>
          </p>
        </div>
      `
      : '';

  const instructionsMarkup =
    params.instructions.length > 0
      ? `
        <div style="margin: 18px 0 0; padding: 14px 16px; background-color: #FBF8EE; border-left: 4px solid #D4A000; border-radius: 8px;">
          <div style="font-size: 12px; font-weight: 700; color: #1B3B20; text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 6px;">
            Next Steps
          </div>
          <ol style="margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.6; color: #2D3D2F;">
            ${params.instructions.map((step) => `<li style="margin-bottom: 4px;">${escapeHtml(step)}</li>`).join('')}
          </ol>
        </div>
      `
      : '';

  const expiryMarkup = params.expiryNotice
    ? `
      <p style="margin: 16px 0 0; padding: 10px 14px; background-color: #FFF4E5; border: 1px solid #F2C57C; border-radius: 10px; font-size: 12px; font-weight: 600; color: #7B4B00;">
        ${escapeHtml(params.expiryNotice)}
      </p>
    `
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F3EFE2; font-family: Arial, Helvetica, sans-serif; color: #1E2D1F;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #F3EFE2; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #FDFCF9; border: 2px solid #D4A000; border-radius: 20px; overflow: hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color: #1B3B20; padding: 26px 28px; text-align: center; border-bottom: 3px solid #D4A000;">
              ${
                safeLogoSrc
                  ? `<img src="${escapeHtml(safeLogoSrc)}" alt="Lumad Lingua Logo" width="56" height="56" style="display: block; margin: 0 auto 12px; width: 56px; height: 56px; border-radius: 14px; border: 2px solid #D4A000; object-fit: cover;" />`
                  : ''
              }
              <div style="font-size: 22px; font-weight: 800; letter-spacing: 0.3px; color: #FFFFFF;">
                LUMAD LINGUA
              </div>
              <div style="margin-top: 4px; font-size: 12px; font-weight: 600; color: #F0C94A;">
                Gamified Mansaka Language Learning &amp; Sentiment Analysis System
              </div>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 28px;">
              <span style="display: inline-block; padding: 5px 12px; border-radius: 999px; background-color: #EAF3EB; border: 1px solid #B7D4BC; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; color: #1B3B20;">
                ${escapeHtml(params.badgeLabel)}
              </span>

              <h1 style="margin: 14px 0 10px; font-size: 21px; line-height: 1.3; font-weight: 800; color: #1B3B20;">
                ${escapeHtml(params.heading)}
              </h1>

              <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.6; color: #1E2D1F;">
                ${escapeHtml(params.greeting)}
              </p>

              <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #364738;">
                ${escapeHtml(params.introText)}
              </p>

              ${detailsMarkup}
              ${codeMarkup}
              ${ctaMarkup}
              ${secondaryCtaMarkup}
              ${instructionsMarkup}
              ${expiryMarkup}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #F6F3E8; padding: 18px 28px; border-top: 1px solid #E5DFCA; text-align: center;">
              <p style="margin: 0; font-size: 11px; line-height: 1.6; color: #5A6B5C;">
                This automated security notification was sent by <strong>Lumad Lingua</strong>.<br />
                If you did not expect this message, please contact your system administrator immediately.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [
    `LUMAD LINGUA — ${params.badgeLabel}`,
    '',
    params.heading,
    '',
    params.greeting,
    params.introText,
    ...(params.detailRows?.map((r) => `${r.label}: ${r.value}`) ?? []),
    ...(params.highlightCodeValue
      ? [`${params.highlightCodeLabel || 'Temporary Password'}: ${params.highlightCodeValue}`]
      : []),
    ...(safeCtaUrl && safeCtaUrl !== '#' ? [`Action Link: ${safeCtaUrl}`] : []),
    ...(safeSecondaryCtaUrl && safeSecondaryCtaUrl !== '#'
      ? [`Verification Link: ${safeSecondaryCtaUrl}`]
      : []),
    ...params.instructions.map((s, idx) => `${idx + 1}. ${s}`),
    ...(params.expiryNotice ? ['', params.expiryNotice] : []),
  ];

  return {
    subject: params.subject,
    html,
    text: textParts.join('\n'),
  };
}

export function buildVerificationEmail(input: {
  recipientName?: string;
  email: string;
  verifyUrl: string;
  expiresInLabel?: string;
  logoSrc?: string;
}): BrandedEmailTemplate {
  const greeting = input.recipientName?.trim()
    ? `Maayad na allaw, ${input.recipientName.trim()}!`
    : 'Maayad na allaw!';
  return buildBrandedEmailShell({
    subject: 'Verify your Lumad Lingua email address',
    preheader: 'Complete your email verification to activate full Lumad Lingua account access.',
    badgeLabel: 'Email Verification',
    heading: 'Confirm Your Email Address',
    greeting,
    introText:
      'Thank you for registering with Lumad Lingua. Please verify your email address to activate your account and access all authorized features.',
    detailRows: [{ label: 'Registered Email', value: input.email }],
    ctaLabel: 'Verify Email Address',
    ctaUrl: input.verifyUrl,
    instructions: [
      'Click the Verify Email Address button above to validate your account.',
      'Return to the Lumad Lingua portal and sign in (or click "I\'ve Verified" if already signed in).',
      'Keep your credentials private and never share verification links with anyone.',
    ],
    expiryNotice: `Security notice: This verification link expires in ${input.expiresInLabel ?? '24 hours'} and can only be used once.`,
    logoSrc: input.logoSrc,
  });
}

export function buildAdminTempCredentialsEmail(input: {
  recipientName: string;
  email: string;
  roleLabel: string;
  tempPassword: string;
  expiresAtLabel: string;
  loginUrl: string;
  verifyUrl?: string;
  logoSrc?: string;
}): BrandedEmailTemplate {
  const greeting = `Maayad na allaw, ${input.recipientName.trim() || input.email}!`;
  const instructions = [
    'Open the Lumad Lingua portal using the Sign In button below.',
    'Sign in with your email address and the one-time temporary password shown above.',
    'You will be required to set a new personal password immediately before accessing any system features.',
    ...(input.verifyUrl
      ? ['Click "Verify Email Address" below to confirm your email address.']
      : []),
  ];

  return buildBrandedEmailShell({
    subject: 'Your Lumad Lingua Account & Temporary Credentials',
    preheader: 'An administrator created your Lumad Lingua account. Password change is required on first login.',
    badgeLabel: 'Account Provisioned',
    heading: 'Welcome to Lumad Lingua',
    greeting,
    introText:
      'An administrator has created your Lumad Lingua account. Use the temporary credentials below for your first login—you will be prompted to create a permanent password immediately.',
    detailRows: [
      { label: 'Account Email', value: input.email },
      { label: 'Assigned Role', value: input.roleLabel },
      { label: 'Portal Access', value: input.loginUrl },
    ],
    highlightCodeLabel: 'One-Time Temporary Password',
    highlightCodeValue: input.tempPassword,
    ctaLabel: 'Sign In to Lumad Lingua',
    ctaUrl: input.loginUrl,
    secondaryCtaLabel: input.verifyUrl ? 'Verify Email Address' : undefined,
    secondaryCtaUrl: input.verifyUrl,
    instructions,
    expiryNotice: `Important: Temporary credentials expire on ${input.expiresAtLabel} and are invalidated as soon as you set your new password.`,
    logoSrc: input.logoSrc,
  });
}

export function buildPasswordResetEmail(input: {
  recipientName?: string;
  email: string;
  resetUrl: string;
  expiresInLabel?: string;
  logoSrc?: string;
}): BrandedEmailTemplate {
  const greeting = input.recipientName?.trim()
    ? `Maayad na allaw, ${input.recipientName.trim()}!`
    : 'Maayad na allaw!';
  return buildBrandedEmailShell({
    subject: 'Reset your Lumad Lingua password',
    preheader: 'Use this single-use link to securely reset your Lumad Lingua password.',
    badgeLabel: 'Password Recovery',
    heading: 'Reset Your Account Password',
    greeting,
    introText:
      'We received a request to reset the password for your Lumad Lingua account. Click the button below to choose a new password.',
    detailRows: [{ label: 'Account Email', value: input.email }],
    ctaLabel: 'Create New Password',
    ctaUrl: input.resetUrl,
    instructions: [
      'Click the Create New Password button above.',
      'Enter and confirm a strong new password (at least 8 characters with letters and numbers).',
      'Sign in to Lumad Lingua with your new password.',
    ],
    expiryNotice: `Security notice: This reset link expires in ${input.expiresInLabel ?? '1 hour'} and becomes invalid immediately after it is used once. If you did not request this reset, you can safely ignore this email.`,
    logoSrc: input.logoSrc,
  });
}
