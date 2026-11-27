import { useEffect, useRef, useState } from "react";
import { API_BASE, WS_BASE } from "./api";

type Handler = (type: string, data: unknown) => void;

/** Подписка на SSE-поток бэкенда: сервер сам присылает deal/scan-события. */
export function useServerEvents(onEvent: Handler): boolean {
  const [connected, setConnected] = useState(false);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    const source = new EventSource(`${API_BASE}/stream`);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);

    const types = ["ready", "deal", "scan"];
    const listeners = types.map((type) => {
      const listener = (event: MessageEvent) => {
        if (type === "ready") {
          setConnected(true);
          return;
        }
        try {
          handlerRef.current(type, JSON.parse(event.data));
        } catch {
          /* некорректный кадр игнорируем */
        }
      };
      source.addEventListener(type, listener as EventListener);
      return [type, listener] as const;
    });

    return () => {
      for (const [type, listener] of listeners) {
        source.removeEventListener(type, listener as EventListener);
      }
      source.close();
    };
  }, []);

  return connected;
}

/** WebSocket-канал личных уведомлений (комната = user_id). */
export function useAlertsSocket(userId: string, onMessage: (payload: any) => void): boolean {
  const [connected, setConnected] = useState(false);
  const handlerRef = useRef(onMessage);
  handlerRef.current = onMessage;

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retryTimer: number | undefined;
    let closed = false;

    const connect = () => {
      socket = new WebSocket(`${WS_BASE}/ws/alerts?user_id=${encodeURIComponent(userId)}`);
      socket.onopen = () => setConnected(true);
      socket.onclose = () => {
        setConnected(false);
        if (!closed) retryTimer = window.setTimeout(connect, 2000);
      };
      socket.onerror = () => socket?.close();
      socket.onmessage = (event) => {
        try {
          handlerRef.current(JSON.parse(event.data));
        } catch {
          /* ignore */
        }
      };
    };

    connect();

    const ping = window.setInterval(() => {
      if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
    }, 25_000);

    return () => {
      closed = true;
      window.clearInterval(ping);
      window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [userId]);

  return connected;
}
