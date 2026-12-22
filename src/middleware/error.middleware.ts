import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../utils/http.ts';
export const notFound: RequestHandler = (_, res) => {
  res.status(404).json({ error: 'Route not found' });
};
export const errorHandler = (error: any, _req: Request, res: Response, _next: NextFunction) => {
  if (error.name === 'MulterError') {
    res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.message });
    return;
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: 'Validation failed', details: error.issues });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error.code === 'ERR_SQLITE_ERROR' && String(error.message).includes('UNIQUE constraint')) {
    res.status(409).json({ error: 'Duplicate record' });
    return;
  }
  if (error.code === 'ERR_SQLITE_ERROR' && String(error.message).includes('constraint failed')) {
    res.status(400).json({ error: 'Database constraint failed' });
    return;
  }
  if (error.status === 400) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Internal server error' });
};
