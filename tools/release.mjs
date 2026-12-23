// Stages packed archives on npm, then announces them once they are live. The release workflow runs
// this with Node, npm and gh only, so no project dependency runs beside publishing rights.
//   node tools/release.mjs stage <archives>    needs npm trusted publishing
//   node tools/release.mjs finish <archives>   needs GH_TOKEN, GH_REPO and GITHUB_SHA
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Call comes last because it depends on peer and media. */
export const packages = ["peer", "media", "signaling-websocket", "call"];

/** @typedef {{ name: string, version: string, file: string, integrity: string, notes: string }} Archive */
/** @typedef {{ integrity: string, attestations?: object | undefined }} Published */
/** @typedef {(name: string, version: string) => Promise<Published | undefined>} Lookup */

/** @param {string} directory @returns {Archive[]} */
export function readArchives(directory) {
  const files = readdirSync(directory);
  return packages.map((name) => {
    const found = files.filter((file) => new RegExp(`^peerweave-${name}-\\d.*\\.tgz$`).test(file));
    const [match] = found;
    if (!match || found.length > 1)
      throw new Error(`@peerweave/${name}: expected one archive, found ${found.length}`);
    const file = resolve(directory, match);
    /** @param {string} path */
    const read = (path) =>
      execFileSync("tar", ["-xzOf", file, `package/${path}`], { encoding: "utf8" });
    const manifest = JSON.parse(read("package.json"));
    const section = read("CHANGELOG.md")
      .split(/^## /m)
      .find((text) => text.startsWith(`${manifest.version}\n`));
    if (!section) throw new Error(`${manifest.name}: no changelog for ${manifest.version}`);
    return {
      name: manifest.name,
      version: manifest.version,
      file,
      integrity: `sha512-${createHash("sha512").update(readFileSync(file)).digest("base64")}`,
      notes: section.slice(manifest.version.length).trim(),
    };
  });
}

/**
 * @param {Archive[]} archives
 * @param {{ lookup: Lookup, npm: (args: string[]) => unknown }} io
 */
export async function stage(archives, { lookup, npm }) {
  const refused = [];
  for (const { name, version, file } of archives) {
    if (await lookup(name, version)) {
      console.log(`${name}@${version} is already on npm.`);
      continue;
    }
    try {
      npm(["stage", "publish", file, "--access", "public", "--provenance"]);
      console.log(`${name}@${version} is staged.`);
    } catch {
      refused.push(`${name}@${version}`);
    }
  }
  if (refused.length)
    throw new Error(
      `Not staged: ${refused.join(", ")}. See npm's message above. If a version is already staged, ` +
        "approve it on npm, then choose Re-run failed jobs.",
    );
}

/**
 * @param {Archive[]} archives
 * @param {{
 *   lookup: Lookup,
 *   announced: () => string[],
 *   announce: (release: { tag: string, notes: string }) => unknown,
 * }} io
 */
export async function finish(archives, { lookup, announced, announce }) {
  const earlier = new Set(announced());
  const pending = archives
    .map((archive) => ({ ...archive, tag: `${archive.name}@${archive.version}` }))
    .filter(({ tag }) => !earlier.has(tag));
  const problems = [];
  for (const { name, version, integrity, tag } of pending) {
    const live = await lookup(name, version);
    if (!live) problems.push(`${tag} is not live`);
    else if (live.integrity !== integrity) problems.push(`${tag} differs from this build`);
    else if (!live.attestations) problems.push(`${tag} has no provenance`);
  }
  if (problems.length) throw new Error(`Nothing announced: ${problems.join("; ")}.`);
  for (const { tag, notes } of pending) announce({ tag, notes });
}

/** @type {Lookup} */
async function fromNpm(name, version) {
  const response = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`npm answered ${response.status} for ${name}`);
  const { versions } = /** @type {{ versions: Record<string, { dist: Published }> }} */ (
    await response.json()
  );
  return versions[version]?.dist;
}

/** npm can take a few minutes to serve a version after its approval. @type {Lookup} */
async function onceLive(name, version) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const live = await fromNpm(name, version);
    if (live) return live;
    console.log(`Waiting for npm to serve ${name}@${version}.`);
    await sleep(30_000);
  }
  return undefined;
}

/** @param {string[]} args @param {string} [input] */
const gh = (args, input) =>
  execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] });

if (import.meta.main) {
  const [command, directory] = process.argv.slice(2);
  if (!directory || (command !== "stage" && command !== "finish"))
    throw new Error("Usage: node tools/release.mjs stage|finish <archives>");
  const archives = readArchives(resolve(directory));
  if (command === "stage") {
    await stage(archives, {
      lookup: fromNpm,
      npm: (args) => execFileSync("npm", args, { stdio: "inherit" }),
    });
    console.log(
      "Approve staged versions on npm, call last. Then approve the finish job on GitHub.",
    );
  } else {
    const commit = process.env.GITHUB_SHA;
    if (!commit) throw new Error("GITHUB_SHA is required");
    await finish(archives, {
      lookup: onceLive,
      announced: () =>
        JSON.parse(gh(["release", "list", "--limit", "1000", "--json", "tagName"])).map(
          (/** @type {{ tagName: string }} */ release) => release.tagName,
        ),
      announce: ({ tag, notes }) => {
        const args = ["release", "create", tag, "--target", commit, "--title", tag];
        const latest = tag.startsWith("@peerweave/call@");
        console.log(gh([...args, `--latest=${latest}`, "--notes-file", "-"], notes).trim());
      },
    });
  }
}
