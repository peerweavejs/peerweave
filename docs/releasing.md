# Release procedure

Status: the owner authorized publishing 0.1.0 on 2026-12-23, before the
[real-device and network checks](device-checks.md). Each later publication needs its own approval.

## How it works

The [release workflow](../.github/workflows/release.yml) builds, stages and announces packages. npm
trusts only that workflow, and only to stage. A version goes live when the owner approves it on npm
with two-factor authentication. No npm token exists, and every release has provenance: npm's record
of the commit and workflow that built it.

Each package has its own version. A release covers whichever versions npm does not have yet, and tags
each one, such as `@peerweave/peer@0.1.0`.

## One-time setup

Merge the workflow to `main` first. A new package needs steps 1 and 2 again; add it to `packages` in
`tools/release.mjs`.

1. Turn on two-factor authentication for the npm account that owns `@peerweave`. The GitHub
   organization is `peerweavejs`, so the two names differ.
2. In a terminal, run the setup. It reserves missing names with an empty 0.0.0, lets the workflow
   stage each package, and stops tokens from publishing. Without `--apply` it only shows the steps.

   ```sh
   npm login
   node tools/setup-npm.mjs --apply
   ```

3. On GitHub, open Settings, Environments and create `npm`. Add the owner as a required reviewer and
   allow deployments from `main` only. Do this before the first release: GitHub otherwise creates the
   environment without any approval.
4. Under Settings, Rules, Rulesets, protect `main`: restrict deletions, block force pushes, require a
   pull request (0 approvals, for a sole owner), and require the `verify` status check. Add a tag ruleset for `@peerweave/*` that
   restricts updates and deletions.

## Each release

1. Review `pnpm release:status`, then run `pnpm release:version` and review its diff. It sets the
   versions and changelogs from the Changesets, and updates `call` when `peer` or `media` changes.
   0.1.0 is already set and needs no version step.
2. Run `pnpm pack:release` to inspect the archives, and the
   [real-device and network checks](device-checks.md) where the change calls for them. Merge to `main`.
3. On GitHub, open Actions, Release and choose Run workflow. The full checks run first. Then approve
   the `stage` job.
4. On npm, open the `peerweave` organization, Packages, Staged Packages, and approve each version with two-factor authentication. Approve
   `call` last, because it depends on `peer` and `media`.
5. Back on GitHub, approve the `finish` job. It checks that npm serves exactly what the workflow
   built, with provenance, then creates the tags and GitHub releases.

## When something goes wrong

- **A package was refused while staging.** The others are still staged. Fix the cause and choose
  Re-run failed jobs. If npm says the version is already staged, approve it first; the rerun then
  skips it.
- **`finish` says a version is not live.** Approve it on npm, then choose Re-run failed jobs. Do not
  start a new run, because that builds new archives.
- **npm refuses the workflow.** The trusted publisher must name `peerweavejs/peerweave`,
  `release.yml` and the `npm` environment. Check it with `npm trust list @peerweave/peer`.
- **A bad version is live.** Run `npm deprecate @peerweave/NAME@VERSION "reason"` and release a patch.
  A published version number can never be reused.

## Supported targets

The verified preview uses ESM, modern browser DOM APIs and TypeScript 7 consumer compilation. The
declarations and README examples also compiled with TypeScript 5.4, 5.9 and 6.0 on 2026-12-23.
Packed artifacts pass NodeNext ESM and bundler resolution analysis. CommonJS callers use dynamic
import; no CommonJS build is promised. Node 24 is the development/tooling runtime, not a native
WebRTC runtime. Library imports work in Node without touching browser resources.

Chromium, Firefox and WebKit are tested with the pinned Playwright builds on Linux. The WebKit
engine test is not a claim about actual iPhone/macOS Safari hardware. Still to do:
record actual device/browser versions for camera/microphone permissions, screen picker, autoplay,
audio output, capture ending, backgrounding, device unplug and repeated new sessions. Also record
a call between separate networks, including restricted enterprise/mobile networks and TURN/TLS.

## Executable checks

`check:packages` packs each library with pnpm, runs publint and type-resolution analysis, checks
public declaration isolation, installs every archive plus its real transitive dependencies in a
fresh consumer using an offline pinned pnpm store, imports all packages without browser globals,
and compiles a strict consumer. ESM-only resolution is intentional.

`check:size` builds minified consumer entry bundles, including all runtime dependencies, and checks
gzip budgets: peer 6 kB, media 2.5 kB, call 22 kB, signaling 4 kB. Results are written to
`.artifacts/bundle-sizes.json`; the call measurement includes its orchestration runtime.

`test:turn` creates an authenticated, loopback-only Coturn container with temporary credentials,
forces `iceTransportPolicy:'relay'`, verifies UDP and TCP relay data exchange and ICE restart,
checks the selected candidate is a relay, and tears down everything in `finally`. It requires
Linux host networking/Docker and reserves local port 34780 plus relay ports 49600–49700. The
image is [Coturn 4.19.2-r0](https://github.com/coturn/coturn/releases/tag/docker/4.19.2-r0), pinned by digest.
This is a controlled test fixture, not a production relay configuration.

The reference signaling server binds localhost, bounds client count/frame size and checks browser
origins. Production membership authentication, authorization, operational rate limits and a
credential service remain application responsibilities. Do not expose the development relay as
a production service.
