import { AuthExpiredError } from "@/lib/api/auth";
import { fetchLastLocations } from "@/lib/api/recorder";
import { apiUrl, POLL_INTERVAL_MS, WS_PATH } from "@/lib/config";
import type { RecorderLocation } from "@/types/contracts";

export type LastPositionsHandler = (locations: RecorderLocation[]) => void;

export type LiveConnectionStatus = "live" | "reconnecting" | "polling" | "stale";

export interface LiveUpdates {
  start(): void;
  stop(): void;
}

const WS_RECONNECT_MS = 3000;

export function createLiveUpdates(
  onData: LastPositionsHandler,
  options?: {
    mock?: boolean;
    pollIntervalMs?: number;
    poll?: () => Promise<RecorderLocation[]>;
    onStatus?: (status: LiveConnectionStatus) => void;
  },
): LiveUpdates {
  const mock = options?.mock ?? false;
  const pollIntervalMs = options?.pollIntervalMs ?? POLL_INTERVAL_MS;
  const pollFn = options?.poll ?? (() => fetchLastLocations());
  const onStatus = options?.onStatus;

  let ws: WebSocket | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let authExpired = false;
  let wsOpen = false;

  const emitStatus = () => {
    if (stopped || authExpired) return;
    if (wsOpen) {
      onStatus?.("live");
      return;
    }
    if (reconnectTimer && !mock) {
      onStatus?.("reconnecting");
      return;
    }
    onStatus?.("polling");
  };

  const handlePayload = (raw: string) => {
    try {
      const data = JSON.parse(raw) as RecorderLocation | RecorderLocation[];
      const list = Array.isArray(data) ? data : [data];
      if (list.length) {
        onData(list);
        wsOpen = true;
        onStatus?.("live");
      }
    } catch {
      /* ignore malformed frames */
    }
  };

  const runPoll = () => {
    void pollFn()
      .then((list) => {
        onData(list);
        if (!wsOpen) emitStatus();
      })
      .catch((err: unknown) => {
        if (err instanceof AuthExpiredError) {
          authExpired = true;
          stopped = true;
          ws?.close();
          ws = null;
          if (pollTimer) clearInterval(pollTimer);
          if (reconnectTimer) clearTimeout(reconnectTimer);
        }
      });
  };

  const connectWs = () => {
    if (stopped || authExpired || mock || typeof window === "undefined") return;

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}${apiUrl(WS_PATH)}`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      wsOpen = true;
      onStatus?.("live");
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") handlePayload(ev.data);
    };

    ws.onclose = () => {
      ws = null;
      wsOpen = false;
      if (!stopped && !authExpired) {
        onStatus?.("reconnecting");
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connectWs();
        }, WS_RECONNECT_MS);
      }
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  return {
    start() {
      stopped = false;
      authExpired = false;
      wsOpen = false;
      onStatus?.("polling");
      runPoll();
      pollTimer = setInterval(runPoll, pollIntervalMs);
      if (!mock) connectWs();
    },
    stop() {
      stopped = true;
      if (pollTimer) clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
      ws = null;
      wsOpen = false;
    },
  };
}