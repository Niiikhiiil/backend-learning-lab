import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.ts';
import { asyncRoute } from '../../utils/http.ts';
import { postEmailSend } from './email.controller.ts';
import { sendTemplate } from './template.controller.ts';

export const router = Router();
router.post('/email/send', authenticate, asyncRoute(postEmailSend));
router.post('/email/send-template', authenticate, asyncRoute(sendTemplate));
