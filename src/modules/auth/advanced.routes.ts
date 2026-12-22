import { Router } from 'express';
import { asyncRoute } from '../../utils/http.ts';
import {
  jwtLogin,
  refresh,
  cookieLogin,
  basicProfile,
  requestOtp,
  verifyOtp,
  requestMagic,
  magicPage,
  verifyMagic,
  enrollMfa,
  enableMfa,
  disableMfa,
  createKey,
  listKeys,
  deleteKey,
} from './advanced.controller.ts';
import { oauthStart, oauthCallback, oauthMfa } from './oauth.controller.ts';
export const router = Router();
router.post('/auth/jwt/login', jwtLogin);
router.post('/auth/jwt/refresh', refresh);
router.post('/auth/cookie/login', cookieLogin);
router.get('/auth/basic/profile', basicProfile);
router.post('/auth/otp/request', asyncRoute(requestOtp));
router.post('/auth/otp/verify', verifyOtp);
router.post('/auth/magic/request', asyncRoute(requestMagic));
router.get('/auth/magic/open', magicPage);
router.post('/auth/magic/verify', verifyMagic);
router.post('/auth/mfa/setup', enrollMfa);
router.post('/auth/mfa/enable', enableMfa);
router.post('/auth/mfa/disable', disableMfa);
router.post('/auth/api-keys', createKey);
router.get('/auth/api-keys', listKeys);
router.delete('/auth/api-keys/:id', deleteKey);
router.get('/auth/oauth/:provider/start', oauthStart);
router.get('/auth/oauth/:provider/callback', asyncRoute(oauthCallback));
router.post('/auth/oauth/mfa', oauthMfa);
