import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.ts';
import { getMe, patchMe } from './users.controller.ts';

export const router = Router();
router.get('/me', authenticate, getMe);
router.patch('/me', authenticate, patchMe);
