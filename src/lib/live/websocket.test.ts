import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthExpiredError } from "@/lib/api/auth";
import { createLiveUpdates } from "@/lib/live/websocket";

function stubBrowserWindow(protocol: "http:" | "https:" = "https:") {
  vi.stubGlobal("window", {
    location: { protocol, host: "tracker.test" },
  });
}

describe("live websocket", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reconnects after close", () => {
    vi.useFakeTimers();
    stubBrowserWindow();
    const sockets: Array<{ onclose?: () => void; close: () => void }> = [];
    class MockWebSocket {
      onclose?: () => void;
      onerror?: () => void;
      constructor(..._args: [string]) {
        void _args;
        sockets.push(this);
      }
      close() {
        this.onclose?.();
      }
    }
    vi.stubGlobal("WebSocket", MockWebSocket);

    const live = createLiveUpdates(() => {}, {
      poll: () => Promise.resolve([]),
      pollIntervalMs: 60_000,
    });
    live.start();
    expect(sockets.length).toBe(1);
    sockets[0]!.close();
    vi.advanceTimersByTime(3000);
    expect(sockets.length).toBe(2);
    live.stop();
  });

  it("stops polling on AuthExpiredError", async () => {
    vi.useFakeTimers();
    class MockWebSocket {
      close = vi.fn();
    }
    vi.stubGlobal("WebSocket", MockWebSocket);

    const poll = vi.fn(() => Promise.reject(new AuthExpiredError()));
    const live = createLiveUpdates(vi.fn(), {
      poll,
      pollIntervalMs: 1000,
    });
    live.start();
    await Promise.resolve();
    vi.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(poll.mock.calls.length).toBeGreaterThanOrEqual(1);
    const callsAfter = poll.mock.calls.length;
    vi.advanceTimersByTime(5000);
    expect(poll.mock.calls.length).toBe(callsAfter);
    live.stop();
  });

  it("parses websocket payloads", () => {
    stubBrowserWindow();
    const sockets: Array<{ onmessage?: (ev: { data: string }) => void; close: () => void }> =
      [];
    class MockWebSocket {
      onmessage?: (ev: { data: string }) => void;
      close = vi.fn();
      constructor(..._args: [string]) {
        void _args;
        sockets.push(this);
      }
    }
    vi.stubGlobal("WebSocket", MockWebSocket);

    const onData = vi.fn();
    const live = createLiveUpdates(onData, {
      poll: () => Promise.resolve([]),
      pollIntervalMs: 60_000,
    });
    live.start();
    sockets[0]!.onmessage?.({
      data: JSON.stringify([
        {
          tst: 1,
          lat: 1,
          lon: 2,
          username: "u",
          device: "findmy",
          topic: "t",
        },
      ]),
    });
    expect(onData).toHaveBeenCalled();
    live.stop();
  });
});