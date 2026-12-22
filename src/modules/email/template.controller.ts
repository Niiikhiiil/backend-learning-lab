import type { Request, Response } from 'express';
import { z } from 'zod';
import { sendEmail } from './email.service.ts';
function escapeHtml(text: string) {
  return text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}
export async function sendTemplate(req: Request, res: Response) {
  const data = z
    .object({
      title: z.string().min(1).max(120),
      message: z.string().min(1).max(2000),
      attachReport: z.boolean().default(false),
    })
    .parse(req.body);
  const user = res.locals.user;
  const html =
    '<h1>' +
    escapeHtml(data.title) +
    '</h1><p>Hello ' +
    escapeHtml(String(user.name)) +
    ',</p><p>' +
    escapeHtml(data.message) +
    '</p>';
  const attachments = data.attachReport
    ? [{ filename: 'learning-report.txt', content: Buffer.from(data.title + '\n' + data.message) }]
    : undefined;
  res.json(await sendEmail(String(user.email), data.title, data.message, { html, attachments }));
}
