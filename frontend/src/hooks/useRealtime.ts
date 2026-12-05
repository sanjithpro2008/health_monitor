import { useEffect, useRef } from 'react';
import { socket } from '@/services/socketClient';
import type { WsEventType } from '@/types';

/**
 * Re-runs `reload` whenever one of the given realtime events arrives, and again after the WebSocket
 * reconnects (so nothing missed while offline is lost). Optional `pollMs` is a slow safety-net refresh.
 */
export function useRealtimeReload(events: WsEventType[], reload: () => void, pollMs?: number): void {
  const ref = useRef(reload);
  ref.current = reload;
  const key = events.join(',');

  useEffect(() => {
    const offs = (key.split(',').filter(Boolean) as WsEventType[]).map((ev) =>
      // The handler types differ per event; all we need is "something happened".
      (socket.on as (e: WsEventType, h: () => void) => () => void)(ev, () => ref.current()),
    );
    let first = true;
    let previous = '';
    const offLife = socket.onLifecycle((state) => {
      if (first) {
        first = false;
        previous = state;
        return;
      }
      if (state === 'connected' && previous !== 'connected') ref.current();
      previous = state;
    });
    const timer = pollMs ? setInterval(() => ref.current(), pollMs) : null;
    return () => {
      offs.forEach((off) => off());
      offLife();
      if (timer) clearInterval(timer);
    };
  }, [key, pollMs]);
}
