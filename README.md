# NyxOS Virtual iPhone

A private, browser-based virtual iPhone with a real OS runtime on top of the web platform: boot / lock / home, gestures, a persistent local-first filesystem and state store, a synced backend, 18 working built-in apps, and an installable `.nyxapp` package format that runs third-party apps inside a sandboxed iframe.

- **Live frontend:** https://nyx-ios-emulator.vercel.app
- **Live backend:** https://nyx-ios-emulator-api.onrender.com
- **Health:** https://nyx-ios-emulator-api.onrender.com/api/health
- **Privacy policy:** https://nyx-ios-emulator.vercel.app/privacy
- **Source:** https://github.com/codekingibk/nyx-ios-emulator
- **Encrypted snapshot repository (private):** `codekingibk/nyx-ios-emulator-state`

The production device is a single private owner device. Sign in with the owner passcode to boot it. There is no public sign-up: the backend has exactly one owner account.

## What it is — and what it is not

NyxOS is a faithful iPhone **simulation / emulator UI + OS runtime** in a browser tab. It is not a native iOS emulator and cannot execute Apple `.ipa` binaries, ARM64 native code, or App Store apps. No browser can: iOS apps depend on Darwin/XNU, UIKit, Metal and Apple's signing chain, none of which exist in a web page. See [ARCHITECTURE.md](ARCHITECTURE.md#native-ios--ipa-feasibility) for the full breakdown.

Instead, third-party apps are distributed as **`.nyxapp` packages** (a zip with a manifest and an HTML/JS entry point) and executed inside a sandboxed iframe with a `postMessage` bridge to OS services: per-app storage, Virtual File System, notifications, clipboard, permissions, theme and system info.

## Built-in apps (18)

| App | What actually works |
| --- | --- |
| Phone | Keypad dialer, in-call overlay with running timer, mute / keypad / speaker toggles, recents persisted |
| Messages | Threads, send/receive bubbles, locally simulated replies, persisted history, unread badges |
| Safari | Reader-style page rendering through the backend proxy (`/api/proxy`), back/forward history stack, favorites, in-memory recently visited. No tabs, no bookmarks, no JavaScript sites |
| Music | WebAudio synth engine, transport controls, background playback state |
| Camera | Real webcam via `getUserMedia` when available (permission prompt first), virtual fallback, shutter saves photos to VFS |
| Photos | Grid of camera captures and seeded library images stored in the VFS |
| Weather | Current conditions, hourly/daily forecast, city search; Open-Meteo through the backend with offline fallback |
| Clock | Live clock, world clock, alarms (add/edit/enable), stopwatch, timer |
| Calendar | Month view, add/edit/delete events, persists to VFS |
| Notes | Create/edit/delete notes, autosaved |
| Reminders | Add, check off, delete |
| Calculator | Working arithmetic keypad (+, −, ×, ÷, %, ±, decimals) |
| Maps | Leaflet map with OpenStreetMap tiles, place search (Open-Meteo geocoding via backend), dropped pin + reverse geocode, copy coordinates, center. No turn-by-turn directions |
| Mail | Folders (Inbox / Sent / Trash), compose and send, simulated local replies |
| Contacts | Contact list, detail view, favorite toggle, handoff into Messages and Phone |
| Files | VFS browser: folders, upload, rename, delete, preview text/images |
| App Store | Catalog listing, install / update / remove, sideload a `.nyxapp`, developer publish, native-IPA honesty note |
| Settings | 13 subpages plus root: Device, General, Display & Brightness, Wallpaper, Sounds & Haptics, Network, Battery, Notifications, Privacy & Security (per-app permission reset), Passcode, Sessions (revoke), Sync & Storage, Developer (sideload + publish + reset). All wired to real state |

### Seeded `.nyxapp` packages

Five packages ship in `server/packages/` and are seeded into the catalog at boot:

| Package id | Name | Version | Source |
| --- | --- | --- | --- |
| `com.nyx.focus` | Focus (Pomodoro timer) | 1.1.0 | `packages-src/focus` |
| `com.nyx.habits` | Habits | 1.0.0 | `packages-src/habits` |
| `com.nyx.sketchpad` | Sketchpad | 1.2.0 | `packages-src/sketchpad` |
| `com.nyx.tictactoe` | Tic-Tac-Toe | 1.0.0 | `packages-src/tictactoe` |
| `com.nyx.unitconvert` | Unit Converter | 2.0.1 | `packages-src/unitconvert` |

Rebuild them with `cd server; npm run build:packages`.

## OS surface

- **Boot / lock / home:** boot progress, lock screen with clock and notification previews, optional 4-digit passcode, swipe/tap to unlock, power button on the frame (sleep / wake / power on / restart / shutdown from Settings).
- **Device chrome:** multiple iPhone models (Dynamic Island, notch, home-button classes) with responsive scaling from 390×844 mobile to 1920×1080 desktop, dynamic status bar (time, cellular, Wi-Fi, battery), home indicator, light/dark/system appearance, wallpapers.
- **Gestures:** tap, long press, pointer drag, page swipe, bottom-edge swipe-up (home / app switcher), status-bar drag (left half → Notification Centre, right half → Control Centre), app switcher with recent apps, Spotlight search from the home pill / Search.
- **Home screen:** paginated grid (24 icons per page), 4-icon dock, long-press or right-click context menu. Actions: open, Remove from Home Screen (for removable built-ins), Delete App (for custom packages, with confirm). **No folder system and no drag-to-reorder / jiggle edit mode.**
- **Control Centre:** connectivity toggles, brightness, volume, orientation lock, focus/theme-style controls wired to real settings.
- **Notification Centre:** live list of notifications generated by apps.
- **Permission prompts:** Camera, Location, Notifications, Motion & Fitness, Photos, Microphone requested per app, persisted, resettable from Settings → Privacy & Security; Location Services master switch.
- **Simulation state:** battery level and charging, Wi-Fi / cellular / airplane mode, network online indicator, background auto-replies, toasts.
- **Package runtime:** sandboxed iframe, `window.nyx` bridge, platform status-bar inset injected per device cutout so package headers never collide with the clock or Dynamic Island.

## Persistence in production (important)

Render's free tier allows **one** free Postgres database per workspace, and it is already used by an unrelated project. The backend therefore runs **PGlite** (PostgreSQL compiled to WASM) with a durable encrypted snapshot:

- Every persistent write marks the DB dirty; the snapshot job debounces (`SNAPSHOT_MIN_INTERVAL_MS`, default 8000 ms) and on graceful shutdown writes an encrypted snapshot.
- The snapshot (versioned JSON of all tables) is gzip-compressed and **AES-256-GCM** encrypted with a key derived from `SESSION_SECRET` via scrypt, then written as a single `snapshot.enc` orphan commit on `main` of the private state repository `codekingibk/nyx-ios-emulator-state`.
- At boot, if the `users` table is empty and a snapshot exists, it is fetched, decrypted, verified and imported.
- If `DATABASE_URL` is set (a managed Postgres), the app switches to `pg` and snapshot persistence disables itself automatically.
- Do **not** delete `peoples-choice-db` in the Render workspace; it belongs to another project and is not part of this one.

The health endpoint reports which mode is active:

```json
{"ok":true,"service":"nyxos-api","version":"1.0.0","db":"pglite","persistence":"pglite+encrypted-snapshot","snapshot":{"lastSnapshotAt":"...","lastError":null,"restoredAt":"..."}}
```

On the client, state is local-first: `localStorage` (`nyxos.persisted.v1`) + IndexedDB VFS (`nyxos-fs`) + IndexedDB package bytes (`nyxos-packages`), with debounced push to `PUT /api/devices/:id/state` using optimistic `baseRevision` concurrency (409 → pull + retry) and exponential backoff on failure. VFS files sync through `/api/devices/:id/fs/sync`. Package bytes for store-installed apps are re-downloaded, version/checksum verified and re-cached when a fresh browser restores the device. Sideloaded packages exist only in the browser that installed them.

## `.nyxapp` package format

A `.nyxapp` file is a zip archive (max 1.6 MB compressed, 4 MB uncompressed, 60 files):

```
manifest.json     required, validates against the zod schema
index.html        required entry point (manifest.entry must be "index.html" if present)
...               any static CSS / JS / images
```

`manifest.json` fields: `id` (reverse-DNS, e.g. `com.dev.app`), `name` (≤ 40 chars), `version` (semver `x.y.z`), `developer`, `category`, optional `build`, `tagline`, `description`, `icon` (data URL), `permissions`, `backgroundModes`, `minOSVersion`, `screenshots`.

Inside the iframe, packages call the injected bridge:

```js
const info = await window.nyx.request('system.info');
window.nyx.on('theme', (t) => { document.documentElement.dataset.theme = t; });
```

Bridge methods: `storage.get` / `set` / `remove`, `files.read` / `write` / `list` / `remove`, `notify`, `clipboard.write` / `read`, `permissions.request` / `status`, `system.info`, `close`, `setTitle`. Events: `nyx.ready`, `theme`.

## Local development

Prerequisites: Node 20+, npm 10+.

The backend defaults to port 8787. On this machine 8787 is occupied by an unrelated uvicorn service, so local runs use **8790** (the project's own Python service on 8787 must not be touched).

```powershell
# terminal 1 — backend (PGlite at server/.local/pglite, passcode default: dev-passcode)
cd D:\hackin\ios-emulator\server
$env:PORT = '8790'
npm install
npm run dev

# terminal 2 — client (Vite dev server on 5173, proxies /api to 8790)
cd D:\hackin\ios-emulator\client
$env:NYX_API_PROXY = 'http://127.0.0.1:8790'
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Open http://127.0.0.1:5173 and sign in with `dev-passcode`.

Useful scripts:

| Location | Command | Purpose |
| --- | --- | --- |
| `server/` | `npm run dev` | Compile TypeScript and start the API |
| `server/` | `npm test` | Backend test suite (25 tests: auth, isolation, sync, packages, publish, rate limits, SSRF guards) |
| `server/` | `npm run build:packages` | Rebuild the five seeded `.nyxapp` archives from `packages-src/` |
| `client/` | `npm run dev` | Vite dev server |
| `client/` | `npm run build` | Type-check (`tsc -b`) and production build to `client/dist` |

### Environment variables (backend)

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enforces `OWNER_PASSCODE` and `SESSION_SECRET` |
| `PORT` | `8787` | Render injects `10000` in the container |
| `OWNER_PASSCODE` | `dev-passcode` in dev, required in prod | Min 6 chars; hashed with scrypt |
| `SESSION_SECRET` | dev fallback, required in prod | Min 24 chars; signs sessions and derives the snapshot key and proxy token HMAC |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `DATABASE_URL` | unset | When set, uses `pg` instead of PGlite and disables snapshots |
| `PGLITE_DIR` | `server/.local/pglite` | Embedded DB directory |
| `CORS_ORIGINS` | empty | Comma-separated allowed origins; `https://nyx-ios-emulator.vercel.app` is always allowed, dev adds localhost:5173 / 4173 |
| `PACKAGES_DIR` | `server/packages` | Seeded `.nyxapp` directory |
| `SEED_PACKAGES` | on | Set `0` to skip seeding |
| `SERVE_CLIENT` | unset | Optional directory to serve a built SPA single-origin |
| `PROXY_TIMEOUT_MS` | `9000` | Upstream fetch timeout for `/api/proxy` |
| `STATE_REPO` | unset | Private GitHub repo for encrypted snapshots, e.g. `codekingibk/nyx-ios-emulator-state` |
| `STATE_GITHUB_TOKEN` | unset | Token with contents read/write on the state repo |
| `SNAPSHOT_MIN_INTERVAL_MS` | `8000` | Debounce between snapshot pushes |

Client dev-only variable: `NYX_API_PROXY` (Vite proxy target in `client/vite.config.ts`, default `http://127.0.0.1:8787`). Production API routing lives in `client/vercel.json`: `/api/:path*` rewrites to the Render backend, then `/(.*)` rewrites to `/index.html` for SPA deep links. Do not add `cleanUrls: true` with the catch-all rewrite.

## Deployment

### Frontend — Vercel

Project `nyx-ios-emulator` (Vite, root directory `client/`). Manual CLI deploys from `client/` using the Vercel token stored in `~/.config/dev-credentials.md`:

```powershell
cd D:\hackin\ios-emulator\client
$cred = Get-Content "$HOME\.config\dev-credentials.md" -Raw
$env:VERCEL_TOKEN = [regex]::Match($cred, 'vcp_[A-Za-z0-9]+').Value
npx --yes vercel@latest deploy --prod --yes --token $env:VERCEL_TOKEN
```

The project is linked locally through `client/.vercel/project.json` (project `prj_tzG1ckC95szBIwcY9Yxun5VO33Qn`, org `team_NuSURPYUnPkG8yWQa4myt395`); `.vercel/` is gitignored. It is not git-connected, so merging to `main` does not redeploy the frontend until a CLI deploy runs.

Production build mounts `@vercel/analytics/react` (`<Analytics />`) and `@vercel/speed-insights/react` (`<SpeedInsights />`) in `client/src/App.tsx`, gated on `import.meta.env.PROD`. The `/privacy` route (rendered by `client/src/device/Workspace.tsx`) discloses both.

### Backend — GitHub Actions → GHCR → Render

- Workflow: `.github/workflows/docker-publish.yml`, triggered by pushes to `main` touching `server/**`, `packages-src/**` or the workflow file (or manual `workflow_dispatch`). **Client-only commits do not rebuild the backend.**
- It builds `server/Dockerfile` and pushes `ghcr.io/codekingibk/nyx-ios-emulator-api:latest`.
- Render service `nyx-ios-emulator-api` (`srv-dcnk2mec6qcc73dlik20`, free tier, Oregon, autoDeploy on) pulls the new image and restarts.
- Render env vars include `NODE_ENV=production`, `OWNER_PASSCODE` (matching local `.local/secrets.txt`), `SESSION_SECRET`, `STATE_REPO`, `STATE_GITHUB_TOKEN`, `PGLITE_DIR` (persistent path inside the container filesystem).
- Render free instances sleep after idle; the first request can take roughly 50–60 seconds to cold-start. The client times out at 20 s and the login flow tolerates one retry.

Render service/deploy status can be read with the Render API key from `~/.config/dev-credentials.md` (`rnd_…`, never printed).

### Credentials

| Secret | Location |
| --- | --- |
| Vercel token | `~/.config/dev-credentials.md` (key matching `vcp_…`) |
| Render API key | `~/.config/dev-credentials.md` (key matching `rnd_…`) |
| GitHub push token | Windows git credential helper for `github.com` |
| Owner passcode + session secret | `D:\hackin\ios-emulator\.local\secrets.txt` (gitignored) and Render env vars |
| Vercel project link | `client/.vercel/project.json` (gitignored) |

Never print, commit or paste any of these into source or docs. `.gitignore` excludes `.env*`, `.local/`, `.vercel/`, build output and logs.

## Verification performed

All checks were run in a real Chrome (Playwright-core driving the system Chrome, headless), against the local stack (`127.0.0.1:5173` → backend `127.0.0.1:8790`) and against production.

- **Backend unit/integration tests:** `cd server; npm test` → 25 passed, 0 failed.
- **Client build:** `cd client; npm run build` (`tsc -b && vite build`) → clean.
- **Local interaction E2E (`interact.mjs`):** 25/25 steps passed, 0 console errors, 0 page errors, 0 failed requests. Steps: dock phone call, send message, Safari proxy render, music play/pause, permission reset, camera permission + capture, notes create, calculator 12×7=84, reminders add, clock alarm add, calendar event add, weather city switch, maps search, mail compose/send, contacts handoff, files preview, App Store install focus, package runtime launch, Control Centre, Notification Centre, Spotlight launch, app switcher, all 13 Settings subpages, passcode set → lock → unlock → turn off, reload persistence.
- **Fresh-browser restore E2E (`restore.mjs`):** 3/3 cases, 0 issues.
  - `restore-desktop-1400x900`: new browser context logs in; installed Focus package icon present, package bytes re-downloaded from catalog and rendered in the iframe; note "Kernel Test Note", calendar "NyxOS review", alarm "06:45", wallpaper Dusk selected, weather Lagos, 9 photos restored from backend.
  - `mobile-390x844`: device fits the viewport (378×793 inside 390×844), login has 0 horizontal overflow, calculator 7×6=42, Focus package renders.
  - `desktop-1920x1080`: device scales to 1.020 and fits.
- **Local screenshots inspected:** lock, home, package runtime, Control Centre, Settings sync, mobile lock/home/package, 1920px home/settings.
- **Production HTTP checks:** `/` 200, `/privacy` 200, `/some/deep/link` 200 (SPA fallback), `/robots.txt` 200, `/sitemap.xml` 200 (2 URLs), `/_vercel/insights/script.js` 200, `/_vercel/speed-insights/script.js` 200, `/api/health` 200 via the Vercel rewrite with `"persistence":"pglite+encrypted-snapshot"`.
- **Production browser E2E (`prod-verify.mjs` against `https://nyx-ios-emulator.vercel.app`):** 7/7 steps passed. Privacy page with analytics disclosure, unknown deep link renders the SPA, robots/sitemap, login to home (14 grid + 4 dock = 18 icons), Settings → Sync & Storage shows `pglite+encrypted-snapshot` / PGlite, reload restores the session, analytics requests observed (`insights/script.js` ×4, `speed-insights/script.js` ×3, all 200). Recorded 1 benign request abort: `speed-insights/script.js` aborted when the test navigated away mid-load during the deep-link step. `window.va` and `window.si` are functions in production.
- **Screenshots inspected:** production `/privacy`, login, lock, home (18 icons), Settings sync.

The E2E harness lives outside the repo in this session's temp directory (`C:\Users\Ibukun\AppData\Local\Temp\nyx-e2e`) and is not committed; its results are summarized above and in `CHECKLIST.md`.

## Known limitations

- **No native iOS / IPA execution.** `.nyxapp` HTML packages in a sandboxed iframe are the extension mechanism. A real IPA cannot run in a browser.
- **Production persistence is PGlite + encrypted GitHub snapshot, not Render managed Postgres**, because the free Render workspace already uses its single free database for another project. Expect up to `SNAPSHOT_MIN_INTERVAL_MS` (8 s) of write debounce plus shutdown flush; a hard kill between snapshots can lose the last few seconds of server-side writes (the browser keeps its own local copy and re-pushes on reconnect).
- **Free-tier cold starts** on Render (~50–60 s after idle). First login after idle may need one retry.
- **Home screen has no folders, no drag-reorder, no jiggle/edit mode.** Only long-press / right-click context menu ("Remove from Home Screen" for built-ins, "Delete App" for custom packages).
- **Safari** is a sanitized reader proxy: no scripts, iframes, cookies or logins; no tab bar, no bookmarks; recently visited is in-memory only.
- **Maps** has search, pin, reverse geocode, copy and center; **no directions/routes**.
- **Sideloaded `.nyxapp` packages are browser-local.** The installed-app list syncs in device state, but the bytes live in that browser's IndexedDB. On a different browser the app shows a recovery screen pointing to Settings → Developer. Store-installed packages are re-downloaded and checksum-verified automatically.
- **Package runtime is an iframe**, not a process sandbox: `sandbox="allow-scripts"`, `postMessage` bridge with an origin check on the bridge side; no `allow-same-origin`. It is safe from touching the parent DOM, but it relies on the browser's iframe sandbox rather than OS-level isolation.
- **Simulated behaviours:** Messages and Mail replies are generated locally; Calls are UI-only; Weather and Maps depend on external Open-Meteo / OSM (tile failures do not break layout); battery drains on a timer.
- **Single owner account**, no multi-user signup. Session tokens live in `localStorage` (bearer token), so treat the browser profile as trusted.
- **Package `.nyxapp` max size** 1.6 MB zip / 4 MB unzipped / 60 files. Publish is rate-limited to 20/hour and versions must strictly increase.
- **Vercel frontend is not git-connected**; deploy with the CLI after client changes.

## Repository layout

```
ios-emulator/
├── CHECKLIST.md            live engineering checklist
├── ARCHITECTURE.md         runtime, persistence, backend, security, IPA feasibility
├── README.md               this file
├── .github/workflows/      docker-publish.yml (backend image → GHCR)
├── client/                 React 18 + Vite 5 + TypeScript + zustand + idb + fflate + leaflet
│   ├── src/os/             store, os lifecycle, persist, Sync, VFS, pkgStore, PackageRuntime
│   ├── src/device/         frame, screen, status bar, lock, home, overlays, Control/Notification Centre, Spotlight, AppHost, Workspace
│   ├── src/apps/           18 built-in apps + shared UI
│   ├── src/lib/            api client, devices/models, wallpapers, types, utils
│   ├── src/styles/         base, device, apps CSS
│   └── vercel.json         API rewrite + SPA fallback + headers
├── server/                 Node 20 + Express 4 + TypeScript + zod + cheerio + fflate + pg + @electric-sql/pglite
│   ├── src/routes/         auth, devices (+fs), apps, services
│   ├── src/                app, auth, config, db, schema, snapshot, github-store, proxy, netguard, packages, ratelimit, jobs
│   ├── packages/           five seeded .nyxapp archives
│   ├── scripts/            build-packages.mjs
│   ├── test/               node:test API suite
│   └── Dockerfile          multi-stage build → node:20-alpine
└── packages-src/           sources of the five seeded packages
```
