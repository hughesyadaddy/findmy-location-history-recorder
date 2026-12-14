import type { RecorderLocation } from "@/lib/api/types";
import { apiUrl, WS_PATH } from "@/lib/config";
import { nudgeMockPositions } from "@/lib/mock/store";

export type LastPositionsHandler = (locations: RecorderLocation[]) => void;

export interface LiveUpdates {
  start(): void;
  stop(): void;
}

export function createLiveUpdates(
  mock: boolean,
  onData: LastPositionsHandler,
  poll: () => Promise<RecorderLocation[]>,
  pollIntervalMs: number,
): LiveUpdates {
  let ws: WebSocket | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let mockTimer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const handlePayload = (raw: string) => {
    try {
      const data = JSON.parse(raw) as RecorderLocation | RecorderLocation[];
      const list = Array.isArray(data) ? data : [data];
      if (list.length) onData(list);
    } catch {
      /* ignore malformed frames */
    }
  };

  const connectWs = () => {
    if (stopped || mock || typeof window === "undefined") return;

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}${apiUrl(WS_PATH)}`;
    ws = new WebSocket(url);

    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") handlePayload(ev.data);
    };

    ws.onclose = () => {
      if (!stopped) {
        setTimeout(connectWs, 3000);
      }
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  return {
    start() {
      stopped = false;
      void poll().then(onData).catch(() => {});

      pollTimer = setInterval(() => {
        void poll().then(onData).catch(() => {});
      }, pollIntervalMs);

      if (mock) {
        mockTimer = setInterval(() => {
          onData(nudgeMockPositions());
        }, 8000);
      } else {
        connectWs();
      }
    },
    stop() {
      stopped = true;
      if (pollTimer) clearInterval(pollTimer);
      if (mockTimer) clearInterval(mockTimer);
      ws?.close();
      ws = null;
    },
  };
}