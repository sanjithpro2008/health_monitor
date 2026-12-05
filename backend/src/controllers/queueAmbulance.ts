import type { Request, Response } from 'express';
import { HttpError } from '../middleware/errorHandler';
import * as ambulance from '../services/ambulanceService';
import { logActivity } from '../services/authService';
import * as queue from '../services/queueService';
import type { ArrivalStatus, QueuePriority, QueueStatus, TransferStatus } from '../types';

const tokenLabel = (n: number): string => `R${String(n).padStart(3, '0')}`;

/* ----------------------------- queue ---------------------------- */

/** GET /api/queue (waiting + attending) or /api/queue?scope=today (every token created today). */
export const queueList = (req: Request, res: Response): void => {
  res.json(req.query.scope === 'today' ? queue.listToday() : queue.listActive());
};

export const queueStats = (_req: Request, res: Response): void => {
  res.json(queue.stats());
};

export const queueNextToken = (_req: Request, res: Response): void => {
  res.json(queue.nextTokenNumber());
};

export const queueCreate = (req: Request, res: Response): void => {
  const token = queue.createToken(req.body as queue.NewToken);
  logActivity(req.user ?? null, 'queue_token_created', `${tokenLabel(token.token_number)} ${token.patient_name}`);
  res.status(201).json(token);
};

export const queuePatch = (req: Request, res: Response): void => {
  const patch = req.body as { status?: QueueStatus; priority?: QueuePriority };
  const token = queue.patchToken(req.params.id, patch);
  logActivity(
    req.user ?? null,
    'queue_token_updated',
    `${tokenLabel(token.token_number)}${patch.status ? ` status ${patch.status}` : ''}${patch.priority ? ` priority ${patch.priority}` : ''}`,
  );
  res.json(token);
};

export const queueSetStatus = (req: Request, res: Response): void => {
  const status = (req.body as { status: QueueStatus }).status;
  const token = queue.updateStatus(req.params.id, status);
  logActivity(req.user ?? null, 'queue_token_status', `${tokenLabel(token.token_number)} -> ${status}`);
  res.json(token);
};

export const queueSetPriority = (req: Request, res: Response): void => {
  const priority = (req.body as { priority: QueuePriority }).priority;
  const token = queue.setPriority(req.params.id, priority);
  logActivity(req.user ?? null, 'queue_priority', `${tokenLabel(token.token_number)} -> ${priority} (set by staff)`);
  res.json(token);
};

/** POST /api/queue/next - call the next waiting patient (optionally completing the current one). */
export const queueCallNext = (req: Request, res: Response): void => {
  const { complete_current } = req.body as { complete_current: boolean };
  const result = queue.callNext(complete_current);
  if (result.called) logActivity(req.user ?? null, 'queue_call_next', tokenLabel(result.called.token_number));
  res.json({ ...result, message: result.called ? `Token ${result.called.token_number} called` : 'No patients waiting' });
};

/* --------------------------- ambulance -------------------------- */

export const ambulanceList = (req: Request, res: Response): void => {
  res.json(ambulance.listTransfers(req.user));
};

export const ambulanceGet = (req: Request, res: Response): void => {
  res.json(ambulance.requireTransfer(req.params.id, req.user));
};

export const ambulanceCreate = (req: Request, res: Response): void => {
  res.status(201).json(ambulance.createTransfer(req.body as ambulance.NewTransfer, req.user));
};

/**
 * PATCH /api/ambulance/incoming/:id (alias PUT /api/ambulance/:id/status)
 *  - { transfer_status } is the ambulance crew's workflow (ambulance / admin only)
 *  - { arrival_status } is the hospital's acknowledgement / arrival confirmation (hospital / admin only)
 */
export const ambulanceSetStatus = (req: Request, res: Response): void => {
  const body = req.body as { arrival_status?: ArrivalStatus; transfer_status?: TransferStatus };
  const role = req.user?.role;
  if (body.transfer_status && role !== 'ambulance' && role !== 'admin') {
    throw new HttpError(403, 'Only ambulance staff can update the transfer status');
  }
  if (body.arrival_status && role !== 'hospital' && role !== 'admin') {
    throw new HttpError(403, 'Only hospital staff can acknowledge or confirm arrival');
  }
  let transfer = ambulance.requireTransfer(req.params.id, req.user);
  if (body.transfer_status) transfer = ambulance.updateTransferStatus(transfer.id, body.transfer_status, req.user);
  if (body.arrival_status) transfer = ambulance.updateArrivalStatus(transfer.id, body.arrival_status, req.user);
  res.json(transfer);
};
