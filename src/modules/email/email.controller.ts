import type { Request, Response } from 'express';
import { z } from 'zod';
import { sendEmail } from '../email/email.service.ts';

export const postEmailSend = async (req: Request, res: Response) => {
  const user = res.locals.user;
  const data = z
    .object({ subject: z.string().min(1).max(120), text: z.string().min(1).max(5000) })
    .parse(req.body);
  res.json(await sendEmail(String(user.email), data.subject, data.text));
};
