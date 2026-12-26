# NyxOS Virtual iPhone — Architecture

This document describes how the virtual iPhone is built: the client OS runtime, the backend, persistence, security posture, the `.nyxapp` package format, CI/CD, and an honest assessment of native iOS / IPA execution.

Contents

1. [System overview](#system-overview)
2. [Client architecture](#client-architecture)
3. [Backend architecture](#backend-architecture)
4. [Persistence and durability](#persistence-and-durability)
5. [Security posture](#security-posture)
6. [`.nyxapp` package format and runtime](#nyxapp-package-format-and-runtime)
7. [Native iOS / IPA feasibility](#native-ios--ipa-feasibility)
8. [CI/CD and deployment pipeline](#cicd-and-deployment-pipeline)
9. [Testing](#testing)
10. [Known limitations and trade-offs](#known-limitations-and-trade-offs)

---

## System overview

```
┌──────────────────────────── Browser (Vercel: nyx-ios-emulator.vercel.app) ───────────────────────────┐
│                                                                                                       │
│  React 18 + Vite 5 + TypeScript         zustand store (os/store.ts)                                   │
│  ┌───────────────────────────────┐      ┌──────────────────────────────────────────────────────────┐  │
│  │ device/                       │      │ state: model, boot/power/lock, currentApp, recents,       │  │
│  │ DeviceFrame → Screen          │◄────►│ settings, permissions, notifications, recents, homeOrder, │  │
│  │  StatusBar, HomeScreen,       │      │ customApps, vfsVersion, sync status                       │  │
│  │  LockScreen, AppHost,         │      └──────────────────────────────────────────────────────────┘  │
│  │  ControlCentre, NotifCentre,  │                           │                                         │
│  │  AppSwitcher, Spotlight,      │      os/os.ts: bootDevice, lock/unlock, openApp, goHome,            │
│  │  SystemOverlays, Permission   │      requestPermission, install/uninstall/publish packages,        │
│  └───────────────┬───────────────┘      notify, power/sleep                                 │
│                  │                              │                                                     │
│  apps/* 18 built-in apps    os/PackageRuntime (sandboxed iframe + window.nyx bridge)                  │
│                  │                              │                                                     │
│  ┌───────────────▼──────────────────────────────▼────────────────────────────────────────────────┐    │
│  │ Local persistence:  localStorage nyxos.persisted.v1 (os/persist.ts)                             │    │
│  │                     IndexedDB nyxos-fs (os/VFS.ts)  per-app /data + global /storage              │    │
│  │                     IndexedDB nyxos-packages (os/pkgStore.ts)  raw .nyxapp bytes                  │    │
│  └───────────────────────────────────────────────┬────────────────────────────────────────────────┘    │
│                                                  │ os/Sync.ts (debounced push, backoff, 409 retry)        │
└──────────────────────────────────────────────────┼────────────────────────────────────────────────────┘
                                                   │ HTTPS  /api/*  (Vercel rewrite → Render)
┌──────────────────────────────────────────────────▼────────────────────────────────────────────────────┐
│ Backend (Render: nyx-ios-emulator-api.onrender.com, image ghcr.io/codekingibk/nyx-ios-emulator-api)  │
│                                                                                                       │
│  Express 4 + TypeScript + zod            Routes                                                     │
│  ┌──────────────────────┐  ┌───────────────────────────────────────────────────────────────────┐      │
│  │ auth.ts  scrypt      │  │ /api/auth/*    login, logout, session                            │      │
│  │ sessions bearer HMAC │  │ /api/devices/* create/list/get, state GET/PUT (optimistic rev),   │      │
│  │ ratelimit.ts         │  │                patch, delete, backup, jobs, installations, fs/*   │      │
│  │ netguard.ts SSRF     │  │ /api/apps/*    catalog, package download, publish                 │      │
│  │ proxy.ts cheerio     │  │ /api/geo/search, /api/weather, /api/proxy (HMAC token),           │      │
│  │ packages.ts fflate   │  │ /api/system/status, /api/system/snapshot                          │      │
│  └──────────┬───────────┘  └───────────────────────────────┬───────────────────────────────────────┘      │
│             │                                              │                                          │
│  ┌──────────▼───────────────────────────────┐  ┌───────────▼─────────────────────────────────────┐    │
│  │ db.ts: pg (if DATABASE_URL) or PGlite    │  │ snapshot.ts + github-store.ts                   │    │
│  │ schema.ts: users, sessions, devices,     │  │ dirty-marking wrapper → debounced export →      │    │
│  │  apps, installations, fs_files, jobs,    │  │ gzip → AES-256-GCM (scrypt key) → orphan commit │    │
│  │  meta                                   │  │ to private repo codekingibk/nyx-ios-emulator-   │    │
│  └──────────────────────────────────────────┘  │  state:main:snapshot.enc; restore if users empty│    │
│                                                 └─────────────────────────────────────────────────┘    │
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## Client architecture

Stack: React 18.3.1, Vite 5.4.11, TypeScript 5.7.2, zustand 5.0.2, idb 8.0.1, fflate 0.8.2, leaflet 1.9.4, `@vercel/analytics` 1.5.0, `@vercel/speed-insights` 1.2.0. Entry: `client/src/main.tsx` → `App.tsx`.

### Routing (`App.tsx`, `device/Workspace.tsx`)

- `App.tsx` mounts `<Analytics />` and `<SpeedInsights />` only when `import.meta.env.PROD`.
- Pathname `/privacy` renders `PrivacyPage` (static privacy policy, discloses Vercel Web Analytics and Speed Insights as cookieless aggregate analytics loaded only in production).
- Any other pathname renders the OS workspace. `popstate` is handled for the in-app privacy link; navigation uses `history.pushState`.
- Vercel rewrites: `/api/:path*` → `https://nyx-ios-emulator-api.onrender.com/api/:path*`, then `/(.*)` → `/index.html`, so `/privacy`, `/some/deep/link`, `/robots.txt` and `/sitemap.xml` resolve correctly (static files take precedence over rewrites).

### State store (`os/store.ts`)

A single zustand store (`useOS`) is the OS kernel state:

- Device: `model` (from `lib/devices.ts`: iPhone 17 Pro / 17 Air / 16e / 15 / 14 / SE-class definitions with cutout `island | notch | home`, screen sizes, radii).
- Lifecycle: `booting`, `poweredOff`, `screenOn`, `locked`, `bootCount`, `bootProgress`.
- Shell: `currentApp`, `recents`, `switcherOpen`, `controlCentreOpen`, `notificationCentreOpen`, `spotlightOpen`, `sheet` (confirm/sheet overlays), `permissionPrompt`, `toasts`.
- User data: `settings` (appearance, wallpaper, brightness, volume, silent, wifi/cellular/airplane/wifiName, charging, batterySaver, timeFormat, textSize, reduceMotion, locationServices, dockApps, showBatteryPercent, autoLock…), `permissions` (`Record<appId, Partial<Record<PermissionName, 'granted'|'denied'>>>`), `notifications`, `homeOrder`, `customApps` (`Record<appId, PackageMeta>`), `installations`, `vfsVersion`, `sync` (`synced|syncing|offline|error`, revision), `deviceId`, `revision`, `batteryLevel`, `online`.
- Actions: `goHome`, `patchSettings`, `patchSecurity`, `pushToast`, `setSheet`, etc.

Derived helpers: `resolveAppearance()` returns the effective theme from `settings.appearance` (`light | dark | system`).

### OS lifecycle (`os/os.ts`)

- `bootDevice()` runs boot progress → `booting=false`, `locked=true`; `shutdownDevice()`, `restartDevice()`, `sleepDevice()`, `wakeDevice()`, `togglePowerButton()` drive the frame's side button; auto-lock timer uses `touchActivity()`.
- `lockDevice()` / `unlockDevice()`; a configured 4-digit `settings.passcode` gates unlock.
- `openApp(id)` pushes `currentApp` and updates `recents`; `goHome()` clears app/overlays; `openSwitcher()`.
- `notify()` appends to notification list (also mirrored on lock screen). `requestPermission()` shows an in-OS prompt when the per-app permission is `prompt`, persists the decision, and respects the Location Services master switch. `resetPermission` / `resetAllPermissions`.
- Package lifecycle: `parseNyxPackage(bytes)` (zip read, path traversal check, manifest validation, sha256), `installPackageBytes`, `installFromCatalog(appId)` (fetch bytes from catalog → install → record installation), `uninstallApp`, `sideloadFile(file)`, `publishPackageBytes(bytes)` (developer publish), `loadPackageHtml(appId)` (load cached bytes; if missing and the app came from the store, re-download from the catalog, verify version + sha256, re-cache).
- `startKernel()`: initializes sync (`initSync`), applies document theme, starts battery/background tick, seeds defaults on first boot.
- `defaultPersistedClone()` defines which store slices persist.

### Local persistence (`os/persist.ts`, `os/VFS.ts`, `os/pkgStore.ts`)

- **`nyxos.persisted.v1`** in `localStorage`: settings, permissions, notifications, homeOrder, customApps metadata, recents, deviceId, revision, seeded flag. Missing/corrupt data falls back to defaults.
- **`nyxos-fs`** IndexedDB: a small POSIX-ish VFS (`vfs.readText/writeText/readBytes/writeBytes/list/remove/mkdir`, per-app roots `/apps/<id>/data/...`, shared `/storage/...`, `/DCIM/...` for camera captures, `/notes/...` etc.). `useVfs` / `useAppData` hooks in `apps/shared.tsx` give apps reactive persisted JSON or text files. `appContainer(appId)` gives package apps isolated storage through the bridge.
- **`nyxos-packages`** IndexedDB (`pkgStore.ts`): `{ appId, version, sha256, bytes: ArrayBuffer, installedAt }` keyed by `appId`. Stored apart from the VFS so package bytes are binary and never synced to the backend as files.

### Sync engine (`os/Sync.ts`, `lib/api.ts`)

- Auth: `POST /api/auth/login { passcode }` returns `{ token, session, user }`; token kept in `localStorage['nyxos.token']` and sent as `Authorization: Bearer …`. HTTP `401` clears the token and returns to login.
- `initSync()` → `bootstrap()`: fetches the device list for the owner (creating a default device if none), loads device state, reconciles with local state (newer `revision` wins), pulls VFS changes since the last cursor, updates store, schedules push.
- `schedulePush(1200 ms)` debounces `PUT /api/devices/:id/state` with `{ state, baseRevision }`; on success updates `revision`. On `409` (optimistic concurrency conflict) it re-boots from server state and retries. Other failures back off exponentially from 3 s to 30 s.
- `scheduleFsSync(2500 ms)` pushes queued VFS mutations; `GET /api/devices/:id/fs` (with `since`) pulls remote changes.
- `lib/api.ts` `request()` wraps `fetch` with 20 s timeout (`AbortController`), JSON error normalization (`ApiError` with `status`, `code`), and the token header. Store `sync` status drives the status-bar / Settings indicator (Synced / Syncing / Offline).

### Device chrome and gestures (`client/src/device/`)

- `DeviceFrame.tsx`: measures viewport, scales model screen (e.g. 402×874 for island class) to fit height/width (`data-scale`), renders metal frame, side buttons, cutout; `Screen.tsx` sets CSS vars `--status-h` (54 / 48 / 24), `--home-h`, `--screen-w`, `--screen-h`, applies model cutout attribute, brightness dim, and layers: wallpaper, `AppHost`, `StatusBar`, `HomeIndicator`/bottom edge, `BrightnessDim`.
- `StatusBar.tsx`: clock, cellular/Wi-Fi/charging/battery icons; drag from left 55 % opens Notification Centre, right 45 % opens Control Centre. Gesture uses a rect captured at `pointerdown` because React clears `event.currentTarget` before the window-level `pointerup` runs.
- `LockScreen.tsx`: date, large clock, charging line, notification previews, unlock hint; passcode keypad when `settings.passcode` is set.
- `HomeScreen.tsx`: pages of up to 24 icons, dock of 4, Spotlight entry pill (search icon opens Spotlight), horizontal pointer swipe to change pages; per-icon pointerdown timer (500 ms) or `onContextMenu` opens the context card in `SystemOverlays.tsx`. The context card offers Open, Remove from Home Screen (if the app is removable built-in), or Delete App (custom packages, confirm sheet, uninstall + VFS cleanup). **There is no folder, drag-reorder, or jiggle mode.**
- `AppHost.tsx`: resolves `currentApp` from `APP_COMPONENTS` (`os/appRegistry.ts`) or `PackageRuntime` for custom apps, with an `AppErrorBoundary` crash screen. For missing package bytes it differentiates store apps (retry from App Store) vs sideloaded apps (browser-local; policy text + Settings button).
- `ControlCentre.tsx`: connectivity toggles (airplane, Wi-Fi, cellular, Bluetooth), brightness and volume sliders, rotation lock, silent/focus, appearance or theme toggles, screen mirroring-style placeholder — all wired to `patchSettings`. Sliders measure pointer movement on their track.
- `NotificationCentre.tsx`: live notifications with timestamps, clear.
- `Spotlight.tsx`: search field (auto-focused), filters apps by name and built-in keywords, launches on click.
- `AppSwitcher.tsx`: horizontally scrollable recent app cards; swipe up on a card or press the button to close; tap card to resume; background tap returns home.
- `SystemOverlays.tsx`: context menu, `SheetLayer` (confirm/action sheets with backdrop), `ToastLayer`, `HomeIndicator` bottom-edge swipe-up gesture strip (`data-testid="home-gesture"`), `BrightnessDim`, `ScreenOff` overlay, `PermissionPrompt`.
- `Workspace.tsx`: login screen (`passcode-input`, `login-submit`), boot/connecting screen, device frame, privacy page.
- `BootScreen.tsx`: Apple-style boot with progress and "Connecting…" retry state.

### Built-in apps (`client/src/apps/`)

All 18 apps are React components registered in `os/appRegistry.ts`: `phone, messages, safari, music, camera, photos, weather, clock, calendar, notes, reminders, calculator, maps, mail, contacts, files, appstore, settings`. Shared primitives in `apps/shared.tsx`: `AppRoot`, `Scroll`, `NavBar` (back button `aria-label="Back"`), `LargeTitle`, `Group`, `Row`, `Toggle`, `PillButton`, `IconButton`, `EmptyState`, `ScreenModal`, `ConfirmDialog` (class `alert-box`), `useAppData`/`useVfs`. `render.tsx` holds `AppIcon`, `Icon` (inline SVG set), and `BUILTIN_META` (names, colors, glyphs, keywords). `apps/handoff.ts` passes contact/message targets between apps via store.

Feature truth per app is tabulated in [README.md](README.md#built-in-apps-18). Highlights and known omissions:

- **Safari** fetches `/api/proxy?url=…&t=<HMAC>` (the token is minted by the backend on a prior request) and displays sanitized article HTML; own back/forward stack; six static favorites; no tabs/bookmarks.
- **Maps** uses Leaflet with OSM tiles, `/api/geo/search` (Open-Meteo geocoding), drop-pin reverse geocode, copy and center buttons; no routing.
- **Settings** has root + 13 subpages:
  `device, general, display, wallpaper, sound, network, battery, notifications, privacy, security (Passcode), sessions, sync, developer`.
  - Privacy & Security: Location Services master toggle, per-app permission list with Reset and "Reset All" confirm; "No Permission Requests Yet" empty state.
  - Passcode: set/change/disable 4-digit passcode via keypad panel (`settings-pin-key-*`), stored in state (device-local simulation; not a hardware enclave).
  - Sessions: lists backend sessions, revoke buttons.
  - Sync & Storage: live persistence mode from `/api/health` (PGlite embedded, `pglite+encrypted-snapshot`), snapshot timestamps, counts, force sync.
  - Developer: sideload `.nyxapp`, publish package, reset settings, system info.

### Package runtime (`os/PackageRuntime.tsx`)

- Renders `<iframe sandbox="allow-scripts" srcDoc={doc}>` — no `allow-same-origin`, `allow-forms`, `allow-popups`, `allow-top-navigation`.
- `injectBridge(html, statusBarInset(modelId))` injects:
  - `<style data-nyx-platform>html{padding-top:<inset>px !important;height:100% !important;box-sizing:border-box !important;}</style>` where inset is 54 (island), 48 (notch) or 24 (home) to match `--status-h`. All seeded packages paint `html` and `body` with `var(--bg)`, so the reserved strip is seamless and package headers never collide with the clock or Dynamic Island.
  - `<script data-nyx-bridge>` exposing `window.nyx`: `request(method, params) → Promise` with numeric ids, `on(event, fn)`, `off`, plus convenience namespaces (`storage`, `files`, `notify`, `clipboard`, `permissions`, `system.info`, `close`, `setTitle`).
- Parent-side handler verifies `e.source === iframe.contentWindow`, processes `storage.*` against `appContainer(appId)` in the VFS (debounced flush), `files.*` against `/apps/<appId>/…`, `notify` via `notify()`, clipboard via `navigator.clipboard`/execCommand fallback, `permissions.request` via `requestPermission()`, `permissions.status`, `system.info` (theme, model, OS version, locale, timezone, network, battery, text size, reduce motion), `close` → `goHome()`, `setTitle`.
- Theme changes are pushed via `postMessage({ __nyx:1, event:'theme', payload: theme })`; `nyx.ready` payload can set the title.
- The iframe is recreated per launch (`doc` memoized on html + modelId).

### Styling (`client/src/styles/`)

- `base.css`: CSS variables for dark default and `[data-theme='light']`, resets, icon button rules, privacy/legal page styles, app modal chrome helpers.
- `device.css`: frame, screen, status bar variants (`sb-light`/`sb-dark`, cutouts), home screen, lock screen, control/notification centre, Spotlight, switcher, toasts, overlays, package runtime container. `.screen-root` and `.device-screen` use `overflow: hidden; overflow: clip;` so programmatic focus / `scrollIntoView` inside apps can never scroll the OS chrome (status bar stays pinned).
- `apps.css`: per-app layouts, forms, modals, settings pages.
- Theme: `applyDocumentTheme()` sets `data-theme` on `<html>` from `resolveAppearance`.

---

## Backend architecture

Stack: Node 20, Express 4.21.2, TypeScript 5.7.2, zod 3.24.1, cheerio 1.0.0, fflate 0.8.2, pg 8.16.3, `@electric-sql/pglite` 0.2.17. Entry `server/src/index.ts` → `createApp(deps)` in `app.ts`.

### Configuration (`config.ts`)

`loadConfig(env)` validates at boot: `OWNER_PASSCODE` min 6 chars (dev default `dev-passcode`; required in production), `SESSION_SECRET` min 24 chars (dev fallback; required in production), `DATABASE_URL` → `pg` or PGlite at `PGLITE_DIR` (default `server/.local/pglite`), `PORT` (8787; container 10000), `CORS_ORIGINS` (plus always `https://nyx-ios-emulator.vercel.app`, plus dev localhost 5173/4173), `PACKAGES_DIR`, `SERVE_CLIENT`, `PROXY_TIMEOUT_MS` 9000, `SEED_PACKAGES`, `STATE_REPO`, `STATE_GITHUB_TOKEN`, `SNAPSHOT_MIN_INTERVAL_MS` 8000.

### Database (`db.ts`, `schema.ts`)

Tables: `users` (single owner row), `sessions` (token hash, expiry, revoked_at, user_agent), `devices` (owner user_id, name, model, `state` JSONB, revision, updated_at), `apps` (catalog: id PK, name, version, developer, category, manifest JSONB, `package` BYTEA, sha256, size, permissions JSONB, screenshots JSONB, created/updated), `installations` (device_id, app_id, version, source), `fs_files` (device_id, path, content BYTEA/text, updated_at BIGINT cursor), `jobs` (background job queue/status), `meta`. Migrations are idempotent `CREATE TABLE IF NOT EXISTS` / `ALTER` statements run at boot (`migrate(db)`).

`createDb()` returns `{ kind: 'pg' | 'pglite', query, close }`. In `index.ts`, `query` is wrapped so any persistent write (`isPersistentWrite(sql)`) calls `snapshots.markDirty()`. `JobRunner.start(15_000)` polls the queue: `session.gc` (expired sessions), `fs.gc`, `catalog.verify` (re-hash seeded packages), `state.snapshot` (force flush).

`ensureOwner(db, passcode)` upserts the single owner with scrypt hash `scrypt$N$r$p$salt$hash` if missing; if the passcode env changed, the owner hash is updated.

### Auth (`auth.ts`, `routes/auth.ts`)

- Login: `POST /api/auth/login { passcode }` — scrypt verify with NFKC normalization and constant-time compare; on failure 401 `invalid_passcode`; limiter: **8 attempts / 15 min per IP** (lockout window 15 min). Creates a session row containing the SHA-256 hash of an HMAC-signed random bearer token; returns `{ token, session, user }`.
- `requireAuth(db)` middleware parses `Authorization: Bearer <token>`, looks up the hash in `sessions`, rejects missing/revoked/expired, and updates `last_seen_at`. All device, app, fs, system routes sit behind it.
- `POST /api/auth/logout` revokes current session; `GET /api/auth/session`; `GET /api/auth/sessions` lists; `DELETE /api/auth/sessions/:id` revokes; passcode change endpoint.
- Every device query scopes by `user_id = owner`, and every nested resource (devices, fs files, installations) is checked for ownership → single owner, private data; no cross-account surface exists.

### Devices, state, fs (`routes/devices.ts`, `routes/fs.ts`)

- `GET /api/devices` lists owner devices (created on demand by the client bootstrap with `POST /api/devices`).
- `GET /api/devices/:id` returns state + revision; `PUT /api/devices/:id/state { state, baseRevision }` performs optimistic concurrency: if `baseRevision !== current revision` → `409 state_conflict` with current state; else validates via zod (size-bounded persisted-state schema), bumps revision, marks dirty. State is per-device JSONB.
- `PATCH /api/devices/:id` rename/model; `DELETE /api/devices/:id`; `POST /api/devices/:id/backup` enqueues a backup/snapshot job; `GET /api/devices/:id/jobs`; installations `POST` / `DELETE /api/devices/:id/installations[/:appId]`.
- FS: `GET /api/devices/:id/fs` lists files (+ `since` cursor), `POST /api/devices/:id/fs` upserts files/deletes, payload path-validated (no `..`, absolute normalisation), per-file size caps, device ownership enforced. Content returned on GET including `content` so fresh browsers can restore.

### App catalog (`routes/apps.ts`, `packages.ts`)

- `GET /api/apps` lists catalog with manifest fields (no package bytes). `GET /api/apps/:id/package` returns raw `.nyxapp` bytes (`application/octet-stream`) plus checksum; used by `installFromCatalog` and the fresh-browser re-download path.
- `POST /api/apps/publish` (multipart/raw or JSON base64 — the route accepts the client's upload payload): validates zip, limits (≤ 1.6 MB archive, ≤ 4 MB unzipped, ≤ 60 files, no unsafe paths via a path regex), `manifest.json` zod schema, `index.html` entry; requires version strictly greater than existing catalog version (`compareVersions`) for an update, else creates; sha256 computed; publish limiter **20/hour**. Developer identity is the single owner; `created` flag distinguishes new vs update.
- `seedPackagesFromDir(db, dir)` at boot parses every `*.nyxapp` in `server/packages/`, validates and upserts (skipping if same version already present), logging count.

### Services (`routes/services.ts`, `proxy.ts`, `netguard.ts`)

- `GET /api/geo/search?q=` → Open-Meteo geocoding API (`count=6`), zod `q` 1–80 chars, per-IP limiter 60/min, in-memory TTL cache, 9 s timeout, returns normalized `{ results: [{ name, country, countryCode, admin1, latitude, longitude, timezone, population }] }`. Open-Meteo's geocoder returns an empty `results` array for landmarks like "Eiffel Tower" (it indexes populated places), so the Maps UI shows "No places found — search by city or place name".
- Weather endpoint(s) proxy Open-Meteo forecast by lat/lon (validated ranges) with cache; the client falls back to offline sample data on failure.
- `GET /api/proxy?url=<encoded>&t=<token>`: `verifyProxyToken(secret, t)` HMAC check (token minted via an authenticated endpoint), proxy limiter 90/min, `netguard` blocks private/loopback/link-local/metadata IPv4 & IPv6 ranges, non-http(s) schemes, credentials in URL and redirects to blocked hosts (manual redirect handling, DNS resolution check where used), 9 s timeout, 2 MB response cap, `cheerio` strips scripts/iframes/objects/embeds/styles events/form actions, rewrites relative links to absolute, returns a clean reader HTML with base styles. The route bypasses `X-Frame-Options: DENY` / CSP `frame-ancestors` only for `/api/proxy` so the sanitized document can render in Safari's sandboxed iframe.
- Errors: uniform `{ error: { code, message, details? } }`; JSON body cap 4 MB (`413 payload_too_large`); unknown `/api/*` → 404 `not_found`; global error handler logs and hides internals (500 `internal_error`).
- Headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(self), microphone=(self), geolocation=(self)`, `X-Frame-Options: DENY` + `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` on non-proxy responses. CORS only reflects allowlisted origins. `trust proxy = 1` for Render.

### Rate limits (per IP, `ratelimit.ts`, `deps.ts`)

| Limiter | Budget |
| --- | --- |
| auth login | 8 / 15 min (15 min lockout) |
| general API | 600 / min |
| proxy | 90 / min |
| publish | 20 / hour |
| geo search | 60 / min |

---

## Persistence and durability

### Local-first client

1. Every user-visible change updates zustand and `persist.ts` writes the selected slices to `localStorage` synchronously/debounced. The OS boots from local state even with no network (offline-first).
2. `Sync.ts` pushes state (debounced 1.2 s) and VFS deltas (debounced 2.5 s) to the backend; failures retry with exponential backoff (3 s → 30 s cap) and periodic bootstrap every 30 s when online and logged in.
3. Conflicts: server revision is authoritative; `PUT` with stale `baseRevision` returns 409 + current state; client adopts server state and re-applies/retries. This is optimistic concurrency, not CRDT merge — the last successful push after a conflict wins.
4. A fresh browser logs in → `bootstrap()` pulls device list + state + VFS → local stores rebuilt. Store-installed packages are re-downloaded by `loadPackageHtml` (catalog `/api/apps/:id/package`), verified against `meta.version` and `meta.sha256`, and cached in IndexedDB. Sideloaded packages cannot be restored from the catalog; the UI says so.
5. Sessions persist across reloads via the token in `localStorage`; a new browser requires the passcode.

### Server durability: PGlite + encrypted GitHub snapshots

**Why:** Render's free plan permits one free Postgres database per workspace; the workspace's free database is the unrelated `peoples-choice-db` and must not be removed. The backend therefore runs PGlite on the container filesystem (ephemeral across deploys/restarts on free tier) and layers durable encrypted snapshots on top.

Flow (only when `db.kind === 'pglite'` and `STATE_REPO` + `STATE_GITHUB_TOKEN` are configured):

1. **Dirty tracking:** `index.ts` wraps `db.query`; `isPersistentWrite(sql)` detects INSERT/UPDATE/DELETE on persistent tables (ignoring `jobs`, session touch writes if classified non-persistent) and calls `snapshots.markDirty(sql)`.
2. **Debounced export:** `SnapshotManager` schedules a flush after `minIntervalMs` (default 8000 ms) and `debounceMs`; a background job `state.snapshot` also forces periodic flushes; `SIGINT`/`SIGTERM` graceful shutdown flushes pending changes.
3. **Export:** `exportData(db)` reads `users, sessions, devices, apps, installations, fs_files, meta` in FK-safe order, encoding `BYTEA` as `{__b64}` and dates as ISO strings → `{ version: 1, createdAt, tables }` JSON.
4. **Encrypt:** `encryptSnapshot(plain, SESSION_SECRET)`: gzip, key = `scrypt(SESSION_SECRET, 'nyxos-snapshot-v1', 32, N=16384, r=8, p=1)`, random 12-byte IV, AES-256-GCM, output `NYXSNAP1 || iv || tag || ciphertext`.
5. **Upload:** `GitHubSnapshotStore` uses the GitHub Git Data API against `codekingibk/nyx-ios-emulator-state` (private): create blob → create tree with `snapshot.enc` → create commit with **no parents** → `PATCH refs/heads/main` (force). Each snapshot therefore replaces history: the repo stores only the latest state, and the old ciphertext is not retained in history.
6. **Status:** `lastSnapshotAt`, `lastError`, `restoredAt` surfaced by `/api/health` and `/api/system/status` and shown in Settings → Sync & Storage. On upload failure `lastError` is recorded and the snapshot is retried on the next dirty cycle.
7. **Restore at boot:** after `migrate()`, if a store is configured, `restoreIfNeeded()` fetches `snapshot.enc` from `main`; if missing → nothing. If present, decrypt+gunzip+JSON parse, and if the local `users` table is empty → `importData()` inserts all tables in `INSERT_ORDER` in a transaction (setting BIGINT columns properly), then sets `restoredAt`, `lastSnapshotAt` and clears pending. PGlite data persists on the container disk for the life of the instance; the snapshot covers deploys/cold restarts/new instances.
8. **Auto-disable:** if `DATABASE_URL` is set, `Database.kind === 'pg'`, `persistence` reports `managed-postgres`, and no snapshot store is constructed. On local dev (no `STATE_REPO`), warn log `durable snapshots disabled…`.

Consistency window: up to ~8 s debounce + upload latency can be lost if Render kills the instance hard (OOM/SIGKILL) or crashes before the next snapshot; graceful shutdown and periodic/job flushes cover normal deploys and restarts. The client retains its own copy and re-pushes when the backend returns (the restored revision causes a 409 → pull → retry push path), so normally no data is lost from the user's perspective.

---

## Security posture

| Area | Control |
| --- | --- |
| Owner auth | Single owner; passcode ≥ 6 chars hashed with scrypt (N=16384, r=8, p=1, 64-byte key, 16-byte salt, NFKC normalized); constant-time compare |
| Sessions | Random 32-byte bearer tokens; only SHA-256 hash stored; TTL 30 days; revocable; login limiter 8/15 min |
| Isolation | Every device/fs/app/installation query filters by owner `user_id`; nested resources ownership-checked; one owner makes multi-tenant leakage structurally impossible |
| Input validation | zod on every route body/query; persisted-state schema bounded; JSON limit 4 MB; path-traversal checks on VFS and zip entries; package size limits 1.6 MB / 4 MB / 60 files |
| Rate limiting | auth 8/15 min, API 600/min, proxy 90/min, publish 20/h, geo 60/min |
| SSRF | Proxy accepts http/https only, blocks credentials in URL, resolves and rejects private/loopback/link-local/multicast/metadata ranges for IPv4/IPv6 (incl. `169.254.169.254`, `::1`, `fc00::/7`, IPv4-mapped IPv6), validates each redirect hop, 9 s timeout, 2 MB cap; proxy authenticated by HMAC query token |
| XSS | Safari proxy HTML sanitized by cheerio (scripts, iframes, objects, embeds, event handler attributes, `javascript:` URLs, style removed; relative URLs absolutized); package HTML runs in `sandbox="allow-scripts"` iframe without same-origin; CSP `default-src 'none'; frame-ancestors 'none'` on API responses |
| Secrets | No secrets in source; `.env*`, `.local/`, `.vercel/` gitignored; snapshot encrypted at rest with key derived from `SESSION_SECRET`; GitHub token scoped to the private state repo contents |
| Transport | HTTPS on Vercel and Render |
| Headers | nosniff, no-referrer, Permissions-Policy limited to self, frame denial except the proxy document |
| CORS | Allowlist only; production origin + dev localhost |
| Analytics privacy | Cookieless aggregate Vercel Web Analytics + Speed Insights, PROD-only, disclosed on `/privacy` |

Residual risks / honest gaps: bearer token in `localStorage` (XSS on the app origin would expose it; the app has no user-generated HTML except sanitized proxy and sandboxed iframe content); CSRF is not applicable to bearer tokens (no cookies); passcode hashing protects at rest but the passcode is a device-level lock, not per-action authorization; snapshot repository visibility depends on the GitHub repo staying private; in-memory rate limiters reset on restart and are per-instance (one instance on Render free tier).

---

## `.nyxapp` package format and runtime

- **Archive:** zip via `fflate`. Server limits: compressed ≤ 1,638,400 bytes (1.6 MB), uncompressed ≤ 4,194,304 bytes, ≤ 60 files. Paths must match a safe relative pattern (no leading `/`, no `..` segments, no backslashes, bounded length). Client parser enforces the same limits + size cap.
- **Required files:** `manifest.json` (UTF-8 JSON object) and `index.html` (entry; at root). Additional static assets allowed but the runtime loads only `index.html` via `srcDoc`; relative fetches to archive files do not work (no service URL for the zip). Seeded packages are single-file HTML.
- **`manifest.json` schema (zod):**

  | Field | Rule |
  | --- | --- |
  | `id` | `/^[a-z0-9]+(\.[a-z0-9][a-z0-9-]*)+$/i`-style reverse-DNS, required |
  | `name` | 1–40 chars, required |
  | `version` | semver `\d+\.\d+\.\d+`, required; must increase on publish |
  | `developer` | 1–60 chars, required |
  | `category` | 1–30 chars, required |
  | `entry` | optional, must be `"index.html"` |
  | `build` | optional ≤ 20 |
  | `tagline` | optional ≤ 90 |
  | `description` | optional ≤ 4000 |
  | `icon` | optional data URL ≤ 24,000 chars |
  | `permissions` | optional subset of supported permissions (camera, location, notifications, photos, microphone, motion) |
  | `backgroundModes` | optional subset of `audio`, `refresh` (max 2) |
  | `minOSVersion` | optional ≤ 12 chars |
  | `screenshots` | optional ≤ 6 data URLs, each ≤ 8000 chars |

- **Integrity:** sha256 of the archive stored in catalog (`apps.sha256`) and device `customApps[id].sha256`; `loadPackageHtml` checks re-downloaded bytes against installed version + sha256 before re-caching.
- **Runtime bridge API:** `window.nyx.request(method, params)` / `window.nyx.on(event, handler)` / `window.nyx.off` plus sugar:
  `storage.get/set/remove` (namespaced per-app JSON in `/apps/<id>/data/`), `files.read/write/list/remove`, `notify({title, body})`, `clipboard.write/read`, `permissions.request(name)` / `.status(name)`, `system.info()`, `close()`, `setTitle(title)`. Incoming events: `theme`.
- **Sandbox:** `sandbox="allow-scripts"` (opaque origin, no same-origin, no forms/popups/navigation). Parent checks `event.source === iframe.contentWindow` and accepts only messages with `__nyx: 1`; the bridge only accepts messages whose `source === parent`.
- **Platform inset:** because the iframe fills the virtual screen edge-to-edge under the status bar, `injectBridge` prepends CSS `html { padding-top: <54|48|24>px; box-sizing: border-box; height: 100% }`. Seed packages style `html, body { background: var(--bg) }` and react to `data-theme`, so the inset strip matches the app background.
- **Install paths:** catalog install (bytes fetched from backend → cached in `nyxos-packages`, installation recorded server-side), sideload (file picker in Settings → Developer or App Store; browser-local only), publish (Settings → Developer / App Store uploads to catalog via `/api/apps/publish`).
- **Seed sources:** `packages-src/{focus,habits,sketchpad,tictactoe,unitconvert}/index.html` (+ `manifest.json`), built by `server/scripts/build-packages.mjs` into `server/packages/com.nyx.<name>-<version>.nyxapp`.

---

## Native iOS / IPA feasibility

**Can a browser emulate a real iPhone / run `.ipa` apps? No.** The request for an "iPhone emulator" in a browser has a hard platform boundary:

1. **Binary format / ISA:** an `.ipa` is a zip containing a signed Mach-O ARM64 executable (plus frameworks, assets, `Info.plist`). Running it requires an ARM64 CPU environment and a Darwin-compatible kernel (`XNU`) with Mach ports, `dyld`, entitlements and code-signing enforcement. A web page executes JavaScript/WASM in the browser sandbox; it cannot map Mach-O segments, resolve Apple frameworks or issue Darwin syscalls.
2. **Frameworks:** iOS apps link against UIKit/SwiftUI, CoreAnimation, Metal, Foundation, AVFoundation, CoreLocation, StoreKit, etc. None of these exist as web-runnable binaries. Even a WASM CPU emulator would need reimplementations of the entire iOS userspace and a Metal/GPU translation layer — far beyond a browser tab, and Apple's proprietary code cannot be redistributed anyway.
3. **Signing / DRM:** App Store IPAs are FairPlay-encrypted and tied to Apple ID / device signatures; sideloaded development IPAs are ad-hoc signed and still require Apple's kernel to accept the signature.
4. **Legal / practical:** shipping Apple's iOS runtime images is not permitted; projects like Corellium provide virtualized iOS in dedicated cloud infrastructure, not a web page, and are not a general-purpose browser feature.

**What a realistic project can do, and what NyxOS does:**

- Simulate the iPhone **hardware shell and iOS-like OS runtime** in the browser (this project): boot/lock/home, gestures, built-in apps, settings, permissions, notifications, persistence.
- Provide a **web-native app package format** (`.nyxapp`: zip + `manifest.json` + `index.html` + JS bridge) running in a sandboxed iframe. This is honest about what it is: installable, versioned, permissioned packages that persist per-app data and integrate with OS services — not native ARM binaries.
- The App Store and Developer settings explain this boundary in-product; there is no fake "IPA installer" pretense.
- If actual iOS execution were ever required, the only honest routes are real Apple hardware / device farms, a cloud iOS virtualization service (e.g. Corellium-style infrastructure) embedded via streaming/remote display, or a Xcode Simulator on macOS with streaming — none of which is a pure browser feature and each has major licensing/hardware dependencies.

---

## CI/CD and deployment pipeline

```
 push to main
   ├─ touches client/**, README/ARCHITECTURE/CHECKLIST ─────────────► no CI; deploy frontend manually:
   │                                                                    cd client; npx vercel@latest deploy --prod --yes
   │
   └─ touches server/**, packages-src/**, .github/workflows/docker-publish.yml
          │
          ▼
   GitHub Actions: Publish backend image (docker-publish.yml)
     checkout → setup-buildx → login ghcr.io (GITHUB_TOKEN, packages: write)
     → docker/build-push-action: context server/, push tag ghcr.io/codekingibk/nyx-ios-emulator-api:latest
          │
          ▼
   Render service nyx-ios-emulator-api (autoDeploy=yes) pulls :latest → new deploy → live
```

- Render service: `srv-dcnk2mec6qcc73dlik20`, `https://nyx-ios-emulator-api.onrender.com`, free plan, Oregon. Latest verified deploy: `dep-dcnkuh59fdbs73eb5es0` → `live`, health `persistence: "pglite+encrypted-snapshot"`, snapshot restore/upload timestamps populated (e.g. `restoredAt 2026-12-26T13:09:33.752Z`, `lastSnapshotAt 2026-12-26T13:09:39.776Z`).
- Image: `server/Dockerfile` multi-stage on `node:20-alpine`; build runs `npm ci || npm install`, `npm run build`, `npm prune --omit=dev`. Runtime copies `dist`, `node_modules`, `package.json`, `packages`; `PORT=10000`. `@electric-sql/pglite` must stay in `dependencies` (it was moved in commit `2825b29` because `npm prune --omit=dev` otherwise removes it).
- Vercel: project `nyx-ios-emulator` (`prj_tzG1ckC95szBIwcY9Yxun5VO33Qn`, team `team_NuSURPYUnPkG8yWQa4myt395`), manual CLI deploy from `client/`. Latest verified production deployment `dpl_FLX6sD37ZZ1z3nAC8voHuCFdusbt` READY with aliases `nyx-ios-emulator.vercel.app` and `nyx-ios-emulator-codekingibks-projects.vercel.app`. Not git-connected.
- Server env on Render: `NODE_ENV=production`, `OWNER_PASSCODE`, `SESSION_SECRET`, `STATE_REPO=codekingibk/nyx-ios-emulator-state`, `STATE_GITHUB_TOKEN` (repo contents read/write on state repo), `PGLITE_DIR`, optional `CORS_ORIGINS`. No secret values are stored in the repository.
- Workflow path filter deliberately excludes client-only commits because client deploys are manual; GitHub Actions runs #1–#3 all completed `success` (latest for `177f342`).

---

## Testing

### Backend (`server/test/api.test.ts`, `npm test` → 25 tests, 6 suites, 0 failures)

`node:test` against an in-process PGlite instance and ephemeral HTTP server: login success/failure, auth rate limiting, session revocation/expiry, device create/list/state GET/PUT with revision bump and 409 conflict, ownership isolation, VFS upsert/list/content/since, catalog list/download, package publish validation (bad zip, unsafe path, manifest errors, semver must increase), publish rate limit, installation add/remove, health/system status, proxy SSRF guard cases (localhost, private IPs, metadata IP, file://, credentials in URL), geo/weather input validation.

### Local browser E2E (Playwright-core + system Chrome headless, harness in `C:\Users\Ibukun\AppData\Local\Temp\nyx-e2e`)

- `interact.mjs`: **25/25 pass, 0 console errors/warnings, 0 page errors, 0 failed requests**. Covers every built-in app's core flow, permission prompt + camera capture, Settings all 13 subpages, passcode set/lock/unlock/disable, Control Centre, Notification Centre, Spotlight, app switcher, package runtime (Focus), reload persistence.
- `restore.mjs`: **3/3 pass, 0 issues** with fresh browser contexts at 1400×900, 390×844, 1920×1080. Validates state/VFS restoration from backend, package re-download from catalog, mobile fit and login overflow, desktop scaling.
- Earlier debugging caught and fixed real defects: React `event.currentTarget` null in the status-bar drag listener (captured rect at pointerdown), `.screen-root` accidental programmatic scroll shifting the Chrome (overflow clip), fresh-browser package bytes missing (catalog re-download + sha256 verification), misleading sideload error copy, Maps empty-state wording, package header colliding with status bar (platform inset injection).

### Production verification

- HTTP matrix: `/`, `/privacy`, `/some/deep/link`, `/robots.txt`, `/sitemap.xml`, both `_vercel` analytics scripts, `/api/health` through the rewrite — all 200.
- `prod-verify.mjs`: **7/7 steps pass** (privacy deeplink incl. analytics disclosure, unknown deeplink SPA render, robots/sitemap, login → home with 18 icons, Settings → Sync & Storage showing `pglite+encrypted-snapshot`, reload session restore, analytics requests). **1 benign issue:** `net::ERR_ABORTED` on `speed-insights/script.js` because the unknown-deeplink test navigates away before it finishes loading.
- `analytics-check.mjs`: `window.va` and `window.si` are functions; both `/_vercel/*` scripts return 200 in the browser.
- Screenshots from production inspected: `/privacy`, login, lock, home, Settings sync.

E2E scripts are session-temp tooling and not committed to the repo. Backend tests are committed.

---

## Known limitations and trade-offs

1. **Not native iOS.** No IPA/Mach-O execution; packages are HTML/JS in sandboxed iframes.
2. **PGlite + snapshot instead of managed Postgres** due to Render free-tier one-DB limit; window of up to `SNAPSHOT_MIN_INTERVAL_MS` (8 s) plus upload latency on hard kills; dependent on a private GitHub state repo and token; snapshot repository replaces history each time (single-snapshot durability, not point-in-time history).
3. **Render free tier cold starts** ~50–60 s; first login may require a retry.
4. **Home screen** lacks folders, drag-reorder, jiggle edit mode; context menu supports remove/delete only.
5. **Safari** is a sanitized reader proxy; no scripts, cookies, tabs or bookmarks.
6. **Maps** has no directions/routing.
7. **Sideloaded packages are browser-local** (bytes not uploaded); installed list syncs, bytes don't. Store packages self-heal by catalog re-download.
8. **Simulated external behaviours:** Messages/Mail replies, call UI, weather fallback, battery drain timer.
9. **Single-owner** design; bearer token in `localStorage`; in-memory rate limiters reset on restart; PGlite is single-instance (no horizontal scaling).
10. **Analytics** are Vercel's cookieless aggregate product; no custom events beyond default page views.
11. **Frontend deploys are manual CLI** and not git-connected.
