# Framework and deployment repository boundary

Peerweave owns its browser packages, native/protocol tests, low-level TURN contract, and the
minimal vanilla TypeScript video-call page under `apps/demo`. Use `pnpm dev` for the page and local
reference signaling relay. Keep package-level real-device release criteria here.

The separate **[peerweave-deployment-example](https://github.com/peerweavejs/peerweave-deployment-example)** repository owns the deployable application,
private authentication and room membership, authenticated ICE credentials, Docker images,
Traefik/Coturn Compose projects, richer Gyral examples and their original application/browser
regressions, deployment guides and application/infrastructure CI.
Its canonical GitHub home is `peerweavejs/peerweave-deployment-example`.
Start with that repo's `README.md`, `AGENTS.md` and `docs/webrtc-production.md`.

That app installs the published `@peerweave/*` packages from npm at exact versions. It does not
import this workspace's source tree, so it gets a framework change only after that change is
[released](releasing.md). The richer UI has one owner in that app; this repo's small video page
demonstrates the core API. Future app requirements do not automatically expand the framework's scope.

Plans 004 and 005 record the original deployment work. Their production assets and tests now
live in the separate application repository. Their earlier verification logs are historical.
