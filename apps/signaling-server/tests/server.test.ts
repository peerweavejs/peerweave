import { expect, it } from "vitest";
import WebSocket from "ws";
import { createSignalingServer } from "../src/server.ts";

function client(url: string) {
  const socket = new WebSocket(url);
  const messages: unknown[] = [];
  socket.on("message", (m) => messages.push(JSON.parse(m.toString())));
  return {
    socket,
    messages,
    async open() {
      await new Promise<void>((yes, no) => {
        socket.once("open", yes);
        socket.once("error", no);
      });
    },
    async next(kind: string) {
      await expect
        .poll(() => messages.find((m) => (m as { kind: string }).kind === kind))
        .toBeTruthy();
      return messages.find((m) => (m as { kind: string }).kind === kind) as {
        kind: string;
        sessionId: string;
        polite: boolean;
      };
    },
  };
}
it("pairs two clients, assigns opposite glare roles and relays only the current session", async () => {
  const server = await createSignalingServer({ port: 0 });
  const a = client(server.url),
    b = client(server.url);
  try {
    await Promise.all([a.open(), b.open()]);
    a.socket.send(JSON.stringify({ kind: "join", room: "test" }));
    await a.next("waiting");
    b.socket.send(JSON.stringify({ kind: "join", room: "test" }));
    const one = await a.next("ready"),
      two = await b.next("ready");
    expect(one.sessionId).toBe(two.sessionId);
    expect(one.polite).toBe(false);
    expect(two.polite).toBe(true);
    a.socket.send(
      JSON.stringify({ kind: "signal", sessionId: one.sessionId, payload: { hello: "world" } }),
    );
    await b.next("signal");
    expect(b.messages).toContainEqual({
      kind: "signal",
      sessionId: one.sessionId,
      payload: { hello: "world" },
    });
    a.socket.send(JSON.stringify({ kind: "signal", sessionId: "old", payload: { bad: true } }));
    await a.next("error");
    expect(b.messages).not.toContainEqual(expect.objectContaining({ payload: { bad: true } }));
  } finally {
    a.socket.close();
    b.socket.close();
    await server.close();
  }
});

it("rejects malformed joins and full rooms and gives re-paired clients a fresh session", async () => {
  const server = await createSignalingServer({ port: 0 });
  const a = client(server.url),
    b = client(server.url),
    c = client(server.url);
  try {
    await Promise.all([a.open(), b.open(), c.open()]);
    a.socket.send("{");
    await a.next("error");
    expect(a.messages).toContainEqual({ kind: "error", code: "INVALID_MESSAGE" });
    a.messages.length = 0;
    a.socket.send(JSON.stringify({ kind: "join", room: "bad/room" }));
    await a.next("error");
    expect(a.messages).toContainEqual({ kind: "error", code: "INVALID_ROOM" });
    a.messages.length = 0;
    for (const peer of [a, b]) peer.socket.send(JSON.stringify({ kind: "join", room: "again" }));
    const original = await b.next("ready");
    c.socket.send(JSON.stringify({ kind: "join", room: "again" }));
    await c.next("error");
    expect(c.messages).toContainEqual({ kind: "error", code: "ROOM_FULL" });
    c.messages.length = 0;
    b.messages.length = 0;
    a.socket.close();
    await b.next("peer-left");
    c.socket.send(JSON.stringify({ kind: "join", room: "again" }));
    const repaired = await b.next("ready");
    expect(repaired.sessionId).not.toBe(original.sessionId);
    expect((await c.next("ready")).sessionId).toBe(repaired.sessionId);
  } finally {
    a.socket.close();
    b.socket.close();
    c.socket.close();
    await server.close();
  }
});
it("discards signals that cross a peer's departure but still rejects sessions never held", async () => {
  const server = await createSignalingServer({ port: 0 });
  const a = client(server.url),
    b = client(server.url),
    c = client(server.url);
  const signal = (sessionId: string, payload: unknown) =>
    JSON.stringify({ kind: "signal", sessionId, payload });
  try {
    await Promise.all([a.open(), b.open(), c.open()]);
    for (const peer of [a, b]) peer.socket.send(JSON.stringify({ kind: "join", room: "leave" }));
    const original = await a.next("ready");
    b.socket.close();
    await a.next("peer-left");
    // To the relay these are frames already in flight when the peer left, before and after re-pairing.
    a.socket.send(signal(original.sessionId, "late-while-waiting"));
    a.messages.length = 0;
    c.socket.send(JSON.stringify({ kind: "join", room: "leave" }));
    const repaired = await a.next("ready");
    a.socket.send(signal(original.sessionId, "late-after-pairing"));
    a.socket.send(signal(repaired.sessionId, "current"));
    await c.next("signal");
    expect(c.messages.filter((m) => (m as { kind: string }).kind === "signal")).toEqual([
      { kind: "signal", sessionId: repaired.sessionId, payload: "current" },
    ]);
    a.socket.send(signal("never-issued", "bogus"));
    a.socket.send("{");
    // Replies are ordered: once the malformed frame is answered, every earlier rejection is visible.
    await expect.poll(() => a.messages).toContainEqual({ kind: "error", code: "INVALID_MESSAGE" });
    expect(a.messages.filter((m) => (m as { kind: string }).kind === "error")).toEqual([
      { kind: "error", code: "SESSION_MISMATCH" },
      { kind: "error", code: "INVALID_MESSAGE" },
    ]);
    // Another member's retired session is not this member's history.
    c.socket.send(signal(original.sessionId, "foreign"));
    await c.next("error");
    expect(c.messages).toContainEqual({ kind: "error", code: "SESSION_MISMATCH" });
  } finally {
    a.socket.close();
    b.socket.close();
    c.socket.close();
    await server.close();
  }
});
it("remembers only the 64 most recent sessions a member held", async () => {
  const server = await createSignalingServer({ port: 0 });
  const a = client(server.url);
  const arrival = (kind: string) =>
    new Promise<{ sessionId: string }>((resolve) => {
      a.socket.on("message", function listen(data) {
        const message = JSON.parse(data.toString());
        if (message.kind !== kind) return;
        a.socket.off("message", listen);
        resolve(message);
      });
    });
  const signal = (sessionId: string | undefined) =>
    a.socket.send(JSON.stringify({ kind: "signal", sessionId, payload: "late" }));
  try {
    await a.open();
    a.socket.send(JSON.stringify({ kind: "join", room: "churn" }));
    await a.next("waiting");
    const sessions: string[] = [];
    for (let departure = 0; departure < 65; departure++) {
      const partner = client(server.url);
      await partner.open();
      const ready = arrival("ready"),
        left = arrival("peer-left");
      partner.socket.send(JSON.stringify({ kind: "join", room: "churn" }));
      sessions.push((await ready).sessionId);
      partner.socket.close();
      await left;
    }
    const [oldest, ...remembered] = sessions;
    a.messages.length = 0;
    for (const sessionId of remembered) signal(sessionId);
    a.socket.send("{");
    signal(oldest);
    // Replies are ordered: silence before the malformed frame shows the other 64 were discarded.
    await expect.poll(() => a.messages).toContainEqual({ kind: "error", code: "SESSION_MISMATCH" });
    expect(a.messages).toEqual([
      { kind: "error", code: "INVALID_MESSAGE" },
      { kind: "error", code: "SESSION_MISMATCH" },
    ]);
  } finally {
    a.socket.close();
    await server.close();
  }
});
it("provides metadata-only health and rejects unauthorized browser origins", async () => {
  const server = await createSignalingServer({ port: 0 });
  try {
    const response = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(await response.json()).toEqual({ service: "peerweave-signaling", status: "ok" });
    const socket = new WebSocket(server.url, { origin: "https://untrusted.example" });
    await expect(
      new Promise<void>((resolve, reject) => {
        socket.once("open", resolve);
        socket.once("error", reject);
      }),
    ).rejects.toThrow("403");
    await server.close();
    await server.close();
  } finally {
    await server.close();
  }
});
