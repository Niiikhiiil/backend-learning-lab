import { Router } from 'express';
import { authorize } from '../../middleware/auth.middleware.ts';
import { getCategories, postCategories, deleteCategoriesId } from './categories.controller.ts';

export const router = Router();
router.get('/categories', getCategories);
router.post('/categories', authorize('admin'), postCategories);
router.delete('/categories/:id', authorize('admin'), deleteCategoriesId);
