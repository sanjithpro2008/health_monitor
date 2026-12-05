import type { IncomingMessage, Server } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { logger } from '../config/logger';
import { authenticateToken } from '../services/authService';
import { canAccessPatient } from '../services/accessService';
import type { AuthUser, WsEventName } from '../types';

const HEARTBEAT_MS = 20_000;
const MAX_BUFFERED_BYTES = 1_000_000; // skip slow clients instead of growing memory

interface AliveSocket extends WebSocket {
  isAlive?: boolean;
  user?: AuthUser;
}

type Snapshot = () => Array<{ event: WsEventName; payload: unknown }>;

interface TransferLike {
  receiving_hospital?: string | null;
  ambulance_id?: string | null;
  sending_clinic?: string | null;
  created_by?: string | null;
  transfer?: TransferLike;
}

/** Login token for WebSocket clients: ws://host:5000/ws?token=<jwt> (browsers cannot set headers on WebSocket). */
function tokenFromRequest(req: IncomingMessage): string | null {
  try {
    return new URL(req.url ?? '', 'http://localhost').searchParams.get('token');
  } catch {
    return null;
  }
}

/**
 * Which events does each role receive? Mirrors the REST permissions so the realtime channel
 * does not leak more than the API would.
 */
function isVisibleTo(user: AuthUser, event: WsEventName, payload: unknown): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'doctor') return isVisibleToDoctor(user, event, payload);
  switch (event) {
    case 'sensor_update':
    case 'ecg_samples':
    case 'device_status':
    case 'alert_created':
    case 'alert_updated':
      return user.role === 'clinic';
    case 'referral_created':
    case 'referral_updated': {
      const r = payload as { to_hospital: string; from_clinic: string | null; created_by: string };
      if (user.role === 'hospital') return !user.organization || r.to_hospital === user.organization;
      if (user.role === 'clinic') return r.created_by === user.id || (!!user.organization && r.from_clinic === user.organization);
      return false;
    }
    case 'queue_update':
      return user.role === 'hospital';
    case 'ambulance_patient':
    case 'transfer_status_update': {
      const raw = payload as TransferLike;
      const t = raw.transfer ?? raw;
      const org = user.organization;
      if (user.role === 'hospital') return !org || !t.receiving_hospital || t.receiving_hospital === org;
      if (user.role === 'ambulance') return !org || !t.ambulance_id || t.ambulance_id === org;
      if (user.role === 'clinic') return t.created_by === user.id || (!!org && t.sending_clinic === org);
      return false;
    }
    case 'notification': {
      const n = payload as { audience?: string[]; organization?: string | null };
      if (!n.audience?.includes(user.role)) return false;
      return !n.organization || n.organization === user.organization;
    }
    default:
      return false;
  }
}

/** Doctors get patient data only for patients they are authorized for. */
function isVisibleToDoctor(user: AuthUser, event: WsEventName, payload: unknown): boolean {
  const p = (payload ?? {}) as {
    patient_id?: string | null;
    to_hospital?: string;
    audience?: string[];
    organization?: string | null;
    user_id?: string;
  };
  switch (event) {
    case 'sensor_update':
    case 'ecg_samples':
    case 'alert_created':
    case 'alert_updated':
      return canAccessPatient(user, p.patient_id);
    case 'referral_created':
    case 'referral_updated':
      return !!user.organization && p.to_hospital === user.organization;
    case 'queue_update':
      return !!user.organization;
    case 'notification':
      if (!p.audience?.includes('doctor')) return false;
      if (p.organization && p.organization !== user.organization) return false;
      if (p.user_id && p.user_id !== user.id) return false;
      return !p.patient_id || canAccessPatient(user, p.patient_id);
    default:
      return false;
  }
}

class Hub {
  private wss: WebSocketServer | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private snapshot: Snapshot = () => [];

  /** Optional initial state pushed to every new client (e.g. device_status per device). */
  setSnapshotProvider(fn: Snapshot): void {
    this.snapshot = fn;
  }

  attach(server: Server): void {
    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      // Only signed-in, active users may open the realtime channel.
      verifyClient: (info, done) => {
        const token = tokenFromRequest(info.req);
        const user = token ? authenticateToken(token) : null;
        if (!user) {
          done(false, 401, 'Unauthorized');
          return;
        }
        (info.req as IncomingMessage & { user?: AuthUser }).user = user;
        done(true);
      },
    });

    this.wss.on('connection', (socket: AliveSocket, req: IncomingMessage & { user?: AuthUser }) => {
      socket.isAlive = true;
      socket.user = req.user;
      socket.on('pong', () => {
        socket.isAlive = true;
      });
      socket.on('error', (err) => logger.warn(`WS client error: ${err.message}`));
      socket.on('close', () => logger.info(`WS client disconnected (${this.clientCount()} connected)`));
      // Clients only listen; ignore anything they send.
      socket.on('message', () => undefined);

      logger.info(`WS client connected: ${socket.user?.username ?? 'unknown'} (${this.clientCount()} connected)`);
      this.send(socket, 'hello' as WsEventName, { server: 'ruralcare-backend', time: new Date().toISOString() });
      for (const item of this.snapshot()) {
        if (socket.user && isVisibleTo(socket.user, item.event, item.payload)) this.send(socket, item.event, item.payload);
      }
    });

    this.heartbeat = setInterval(() => {
      this.wss?.clients.forEach((client) => {
        const s = client as AliveSocket;
        if (s.isAlive === false) {
          s.terminate();
          return;
        }
        s.isAlive = false;
        s.ping();
      });
    }, HEARTBEAT_MS);

    this.wss.on('close', () => {
      if (this.heartbeat) clearInterval(this.heartbeat);
    });
  }

  clientCount(): number {
    return this.wss ? this.wss.clients.size : 0;
  }

  /**
   * Envelope: { event, payload, data, ts }.
   * `payload` is what the frontend reads; `data` is the same object for the
   * contract in the project brief. Each client only receives events its role may see.
   */
  broadcast(event: WsEventName, payload: unknown): void {
    if (!this.wss || this.wss.clients.size === 0) return;
    const message = this.encode(event, payload);
    this.wss.clients.forEach((client) => {
      const s = client as AliveSocket;
      if (!s.user || !isVisibleTo(s.user, event, payload)) return;
      if (s.readyState === WebSocket.OPEN && s.bufferedAmount < MAX_BUFFERED_BYTES) {
        s.send(message);
      }
    });
  }

  private send(socket: WebSocket, event: WsEventName, payload: unknown): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(this.encode(event, payload));
  }

  private encode(event: WsEventName, payload: unknown): string {
    return JSON.stringify({ event, payload, data: payload, ts: new Date().toISOString() });
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.wss?.clients.forEach((c) => c.terminate());
    this.wss?.close();
  }
}

export const hub = new Hub();
