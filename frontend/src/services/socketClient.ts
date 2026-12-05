import { WS_URL } from '@/config';
import { getToken } from '@/services/session';
import type { ConnectionState, WsEventMap, WsEventType } from '@/types';

type Handler<K extends WsEventType> = (payload: WsEventMap[K]) => void;

/**
 * WebSocket client for realtime events (ESP32 data, transfers, queue, notifications), with automatic
 * reconnection and exponential backoff (1 s -> 30 s). The login token is sent as ?token=... because
 * browsers cannot set headers on a WebSocket; the backend only accepts signed-in users.
 */
class SocketClient {
  private socket: WebSocket | null = null;
  private handlers: Record<string, Array<(payload: unknown) => void>> = {};
  private lifecycle: Array<(state: ConnectionState) => void> = [];
  private state: ConnectionState = 'disconnected';
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;

  on<K extends WsEventType>(event: K, handler: Handler<K>): () => void {
    const list = (this.handlers[event] ??= []);
    list.push(handler as (payload: unknown) => void);
    return () => {
      this.handlers[event] = (this.handlers[event] ?? []).filter((h) => h !== (handler as unknown));
    };
  }

  onLifecycle(handler: (state: ConnectionState) => void): () => void {
    this.lifecycle.push(handler);
    handler(this.state);
    return () => {
      this.lifecycle = this.lifecycle.filter((h) => h !== handler);
    };
  }

  connect(): void {
    this.wanted = true;
    if (!WS_URL || this.socket) return;
    const token = getToken();
    if (!token) return;
    this.emit('connecting');
    try {
      this.socket = new WebSocket(`${WS_URL}${WS_URL.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`);
    } catch {
      this.socket = null;
      this.emit('disconnected');
      this.scheduleReconnect();
      return;
    }

    this.socket.onopen = () => {
      this.retry = 0;
      this.emit('connected');
    };
    this.socket.onmessage = (msg) => this.dispatch(msg.data);
    this.socket.onclose = () => {
      this.socket = null;
      this.emit('disconnected');
      if (this.wanted) this.scheduleReconnect();
    };
    this.socket.onerror = () => {
      this.socket?.close();
    };
  }

  disconnect(): void {
    this.wanted = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.retry = 0;
    const s = this.socket;
    this.socket = null;
    s?.close();
    this.emit('disconnected');
  }

  private scheduleReconnect() {
    if (!this.wanted || this.timer) return;
    const delay = Math.min(30000, 1000 * 2 ** this.retry);
    this.retry += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, delay);
  }

  private dispatch(raw: unknown) {
    let parsed: { event?: string; payload?: unknown };
    try {
      parsed = JSON.parse(typeof raw === 'string' ? raw : String(raw));
    } catch {
      return;
    }
    if (!parsed || typeof parsed.event !== 'string') return;
    const list = this.handlers[parsed.event];
    if (!list) return;
    [...list].forEach((fn) => {
      try {
        fn(parsed.payload);
      } catch (err) {
        console.error(`socket handler error (${parsed.event})`, err);
      }
    });
  }

  private emit(state: ConnectionState) {
    this.state = state;
    this.lifecycle.forEach((fn) => fn(state));
  }
}

export const socket = new SocketClient();
