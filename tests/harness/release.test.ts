import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { finish, readArchives, stage } from "../../tools/release.mjs";

const names = ["peer", "media", "signaling-websocket", "call"];
let directory: string;

function pack(name: string, version = "0.1.0") {
  const source = resolve(directory, "source", "package");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    resolve(source, "package.json"),
    JSON.stringify({ name: `@peerweave/${name}`, version }),
  );
  writeFileSync(
    resolve(source, "CHANGELOG.md"),
    `# Changelog\n\n## ${version}\n\nNew in ${name}.\n\n## 0.0.9\n\nOlder.\n`,
  );
  const file = resolve(directory, `peerweave-${name}-${version}.tgz`);
  execFileSync("tar", ["-czf", file, "-C", resolve(directory, "source"), "package"]);
}

beforeEach(() => {
  directory = mkdtempSync(resolve(tmpdir(), "peerweave-release-"));
  for (const name of names) pack(name);
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

/** What npm serves once the owner has approved every staged archive. */
function approved() {
  return new Map(
    readArchives(directory).map(({ name, integrity }) => [
      name,
      { integrity, attestations: { url: "https://registry.npmjs.org/" } as object | undefined },
    ]),
  );
}

it("needs exactly one archive for each package", () => {
  expect(readArchives(directory).map(({ name }) => name)).toEqual(
    names.map((name) => `@peerweave/${name}`),
  );
  pack("peer", "0.2.0");
  expect(() => readArchives(directory)).toThrow("@peerweave/peer: expected one archive, found 2");
  rmSync(resolve(directory, "peerweave-peer-0.1.0.tgz"));
  rmSync(resolve(directory, "peerweave-peer-0.2.0.tgz"));
  expect(() => readArchives(directory)).toThrow("@peerweave/peer: expected one archive, found 0");
});

it("stages only versions npm does not serve, with dependencies before call", async () => {
  const archives = readArchives(directory);
  const live = approved();
  const commands: string[][] = [];
  await stage(archives, {
    lookup: async (name) => (name === "@peerweave/media" ? live.get(name) : undefined),
    npm: (args) => commands.push(args),
  });
  expect(commands).toEqual(
    ["peer", "signaling-websocket", "call"].map((name) => [
      "stage",
      "publish",
      resolve(directory, `peerweave-${name}-0.1.0.tgz`),
      "--access",
      "public",
      "--provenance",
    ]),
  );
});

it("stages the remaining packages when one is refused, then reports the failure", async () => {
  const attempts: string[] = [];
  const staging = stage(readArchives(directory), {
    lookup: async () => undefined,
    npm: (args) => {
      attempts.push(String(args[2]));
      if (args[2]?.includes("peerweave-peer-")) throw new Error("already staged");
    },
  });
  await expect(staging).rejects.toThrow("Not staged: @peerweave/peer@0.1.0");
  expect(attempts).toHaveLength(4);
});

it.each([
  ["is not live", (live: ReturnType<typeof approved>) => live.delete("@peerweave/call")],
  [
    "differs from this build",
    (live: ReturnType<typeof approved>) =>
      live.set("@peerweave/call", { integrity: "sha512-other", attestations: {} }),
  ],
  [
    "has no provenance",
    (live: ReturnType<typeof approved>) => {
      const call = live.get("@peerweave/call");
      if (call) call.attestations = undefined;
    },
  ],
])("announces nothing when one version %s", async (reason, change) => {
  const live = approved();
  change(live);
  const releases: string[] = [];
  const finishing = finish(readArchives(directory), {
    lookup: async (name) => live.get(name),
    announced: () => [],
    announce: ({ tag }) => releases.push(tag),
  });
  await expect(finishing).rejects.toThrow(`@peerweave/call@0.1.0 ${reason}`);
  expect(releases).toEqual([]);
});

it("announces each new version with its own changelog and leaves earlier ones alone", async () => {
  const live = approved();
  live.set("@peerweave/media", { integrity: "sha512-earlier-release", attestations: {} });
  const releases: { tag: string; notes: string }[] = [];
  await finish(readArchives(directory), {
    lookup: async (name) => live.get(name),
    announced: () => ["@peerweave/media@0.1.0"],
    announce: (release) => releases.push(release),
  });
  expect(releases).toEqual(
    ["peer", "signaling-websocket", "call"].map((name) => ({
      tag: `@peerweave/${name}@0.1.0`,
      notes: `New in ${name}.`,
    })),
  );
});

it("keeps publishing rights away from jobs that run dependencies", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  const [header = "", body = ""] = workflow.split(/^jobs:$/m);
  expect(header).toMatch(/^on:\n {2}workflow_dispatch:\n\n/m);
  expect(header).toMatch(/^permissions: \{\}$/m);
  expect(workflow).not.toMatch(/secrets\.|NPM_TOKEN/);
  const parts = body.split(/^ {2}([a-z]+):$/m).slice(1);
  const jobs = new Map<string, string>();
  for (let i = 0; i < parts.length; i += 2) jobs.set(parts[i] ?? "", parts[i + 1] ?? "");
  const matching = (pattern: RegExp) =>
    [...jobs].filter(([, text]) => pattern.test(text)).map(([name]) => name);
  expect([...jobs.keys()]).toEqual(["verify", "pack", "stage", "finish"]);
  expect(matching(/id-token: write/)).toEqual(["stage"]);
  expect(matching(/contents: write/)).toEqual(["finish"]);
  expect(matching(/^ {4}environment: npm$/m)).toEqual(["stage", "finish"]);
  expect(matching(/pnpm|npm install|npx/)).toEqual(["pack"]);
});
