import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.ts';
import { asyncRoute } from '../../utils/http.ts';
import { postOrders, getOrders, getOrdersId } from './orders.controller.ts';

export const router = Router();
router.post('/orders', authenticate, asyncRoute(postOrders));
router.get('/orders', authenticate, getOrders);
router.get('/orders/:id', authenticate, getOrdersId);
