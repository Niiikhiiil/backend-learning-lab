import { Router } from 'express';
import { asyncRoute } from '../../utils/http.ts';
import {
  postAuthRegister,
  postAuthLogin,
  postAuthLogout,
  postAuthVerify,
  postAuthForgotPassword,
  postAuthResetPassword,
} from './auth.controller.ts';

export const router = Router();
router.post('/auth/register', asyncRoute(postAuthRegister));
router.post('/auth/login', postAuthLogin);
router.post('/auth/logout', postAuthLogout);
router.post('/auth/verify', postAuthVerify);
router.post('/auth/forgot-password', asyncRoute(postAuthForgotPassword));
router.post('/auth/reset-password', postAuthResetPassword);
