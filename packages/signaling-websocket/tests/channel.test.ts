import { expect, it } from "vitest";
import { createSignalingServer } from "../../../apps/signaling-server/src/server.ts";
import { createSignalingChannel } from "../src/index.js";

it("pairs channels and relays payloads while clearing sessions when a peer leaves", async () => {
  const server = await createSignalingServer({ port: 0 });
  const a = createSignalingChannel({ url: server.url, room: "adapter" }),
    b = createSignalingChannel({ url: server.url, room: "adapter" });
  try {
    await expect.poll(() => a.getState().phase).toBe("ready");
    await expect.poll(() => b.getState().phase).toBe("ready");
    expect(a.getState().session?.sessionId).toBe(b.getState().session?.sessionId);
    const received: unknown[] = [];
    b.onMessage((m) => {
      received.push(m);
    });
    a.send({ hello: "world" });
    await expect.poll(() => received).toEqual([{ hello: "world" }]);
    a.dispose();
    a.dispose();
    await expect.poll(() => b.getState().phase).toBe("waiting");
    expect(b.getState().session).toBeNull();
    expect(() => a.send({})).toThrow();
  } finally {
    a.dispose();
    b.dispose();
    await server.close();
  }
});

it("keeps the remaining channel usable when its signal crosses the peer's departure", async () => {
  const server = await createSignalingServer({ port: 0 });
  let socket: WebSocket | undefined;
  const a = createSignalingChannel({
    url: server.url,
    room: "departure",
    socketFactory: (url) => {
      socket = new WebSocket(url);
      return socket;
    },
  });
  const b = createSignalingChannel({ url: server.url, room: "departure" });
  let c: ReturnType<typeof createSignalingChannel> | undefined;
  try {
    await expect.poll(() => a.getState().phase).toBe("ready");
    const sessionId = a.getState().session?.sessionId;
    b.dispose();
    await expect.poll(() => a.getState().phase).toBe("waiting");
    // The relay sees the same order when a frame sent while ready is still in flight.
    socket?.send(JSON.stringify({ kind: "signal", sessionId, payload: { late: true } }));
    c = createSignalingChannel({ url: server.url, room: "departure" });
    await expect.poll(() => c?.getState().phase).toBe("ready");
    const atA: unknown[] = [],
      atC: unknown[] = [];
    a.onMessage((m) => atA.push(m));
    c.onMessage((m) => atC.push(m));
    await expect.poll(() => a.getState().phase).toBe("ready");
    a.send({ from: "a" });
    await expect.poll(() => atC).toEqual([{ from: "a" }]);
    // Frames to one channel are ordered: this reply proves no earlier rejection arrived.
    c.send({ from: "c" });
    await expect.poll(() => atA).toEqual([{ from: "c" }]);
    expect(a.getState().error).toBeNull();
    expect(a.getState().session?.sessionId).not.toBe(sessionId);
  } finally {
    a.dispose();
    b.dispose();
    c?.dispose();
    await server.close();
  }
});
