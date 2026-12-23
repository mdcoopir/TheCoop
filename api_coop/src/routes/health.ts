import { Router, type Request, type Response } from 'express';

export const healthRouter = Router();

// Liveness check: confirms the Express process is up and listening on PORT
healthRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'coop-api',
    timestamp: new Date().toISOString(),
  });
});