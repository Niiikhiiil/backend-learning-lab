import { Router } from 'express';
import { authorize } from '../../middleware/auth.middleware.ts';
import {
  getProducts,
  getProductsId,
  postProducts,
  postProductsBulk,
  putProductsId,
  patchProductsId,
  deleteProductsId,
  postProductsIdRestore,
} from './products.controller.ts';

export const router = Router();
router.get('/products', getProducts);
router.get('/products/:id', getProductsId);
router.post('/products', authorize('admin'), postProducts);
router.post('/products/bulk', authorize('admin'), postProductsBulk);
router.put('/products/:id', authorize('admin'), putProductsId);
router.patch('/products/:id', authorize('admin'), patchProductsId);
router.delete('/products/:id', authorize('admin'), deleteProductsId);
router.post('/products/:id/restore', authorize('admin'), postProductsIdRestore);
