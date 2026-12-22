import nodemailer from 'nodemailer';

const transport = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_PORT === '465',
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    })
  : nodemailer.createTransport({ jsonTransport: true });

export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  options: { html?: string; attachments?: { filename: string; content: Buffer }[] } = {},
) {
  const result = await transport.sendMail({
    from: process.env.MAIL_FROM || 'learning@example.com',
    to,
    subject,
    text,
    ...options,
  });
  return {
    messageId: result.messageId,
    preview: process.env.SMTP_HOST ? undefined : 'message' in result ? result.message : undefined,
  };
}
