// Prepares each package on npm so the release workflow can stage it. Run once, and again when
// adding a package: npm can only trust a workflow for a package that already exists.
//   node tools/setup-npm.mjs           shows the steps
//   node tools/setup-npm.mjs --apply   runs them; npm asks for two-factor authentication
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { packages } from "./release.mjs";

const root = resolve(import.meta.dirname, "..");
const apply = process.argv.includes("--apply");
const registry = execFileSync("npm", ["config", "get", "registry"], { encoding: "utf8" }).trim();
/** @type {string[]} */
const failed = [];

/** @param {string[]} args @param {string} [cwd] */
function npm(args, cwd = root) {
  console.log(`\n$ npm ${args.join(" ")}`);
  if (!apply || spawnSync("npm", args, { cwd, stdio: "inherit" }).status === 0) return true;
  failed.push(`npm ${args.join(" ")}`);
  return false;
}

/** @param {string} name */
async function exists(name) {
  const { status } = await fetch(new URL(name.replace("/", "%2f"), registry));
  if (status !== 200 && status !== 404) throw new Error(`npm answered ${status} for ${name}`);
  return status === 200;
}

/** @param {string} name */
function reserve(name) {
  const directory = mkdtempSync(resolve(tmpdir(), "peerweave-reserve-"));
  const manifest = {
    name,
    version: "0.0.0",
    description: "Reserved for Peerweave. The first release is 0.1.0.",
    license: "MIT",
    repository: { type: "git", url: "git+https://github.com/peerweavejs/peerweave.git" },
  };
  writeFileSync(resolve(directory, "package.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(
    resolve(directory, "README.md"),
    `# ${name}\n\nReserved for [Peerweave](https://github.com/peerweavejs/peerweave). The first release is 0.1.0.\n`,
  );
  copyFileSync(resolve(root, "LICENSE"), resolve(directory, "LICENSE"));
  console.log(`\n${name} is not on npm yet. Reserving it with an empty 0.0.0:`);
  const reserved = npm(["publish", "--access", "public"], directory);
  rmSync(directory, { recursive: true, force: true });
  return reserved;
}

if (apply && spawnSync("npm", ["whoami"], { stdio: "inherit" }).status !== 0)
  throw new Error("Run npm login first, with the account that owns @peerweave.");
for (const name of packages.map((short) => `@peerweave/${short}`)) {
  if (!(await exists(name)) && !reserve(name)) continue;
  const source = ["--file", "release.yml", "--repository", "peerweavejs/peerweave"];
  npm(["trust", "github", name, ...source, "--environment", "npm", "--allow-stage-publish", "-y"]);
  // Tokens may no longer publish; the workflow may still stage.
  npm(["access", "set", "mfa=publish", name]);
}
if (failed.length) {
  console.error(`\nThese did not succeed. See npm's messages above:\n  ${failed.join("\n  ")}`);
  process.exitCode = 1;
} else console.log(apply ? "\nnpm is ready." : "\nNothing changed. Add --apply to run these.");
