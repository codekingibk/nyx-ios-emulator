# NyxOS Virtual iPhone — Engineering Checklist

Live checklist. Updated as each subsystem lands and is verified. Items marked `[~]` are partial or differ from the original plan; the note says exactly how.

## Phase 1 — Environment audit
- [x] Inspected `D:\hackin` (no existing emulator repo; greenfield build at `D:\hackin\ios-emulator`)
- [x] Confirmed credentials in `~/.config/dev-credentials.md` (Vercel `codekingibk`, Render `My Workspace` / owner `tea-daslqao473hc738t5270`)
- [x] Confirmed GitHub push credential (git credential helper, account `codekingibk`, scopes `gist, repo, workflow`)
- [x] Confirmed runtimes: Node 20.20.0, npm 10.8.2, git 2.40.0, Python 3.12.15, Playwright 1.66.1
- [~] No local Docker, no local Postgres. Local backend uses PGlite (real Postgres WASM). Production also uses PGlite because Render's free tier allows one free Postgres database per workspace and it is already held by an unrelated project (`peoples-choice-db`, preserved); managed Postgres would activate automatically if `DATABASE_URL` were set
- [x] Inventoried existing Render services / Vercel projects; none related, no conflicts. Unrelated uvicorn on `127.0.0.1:8787` left untouched (local backend runs on 8790)

## Phase 2 — Architecture
- [x] `ARCHITECTURE.md` written (runtime, persistence, backend, security, native-iOS feasibility)
- [x] Native iOS / IPA feasibility documented honestly (no native execution on web; `.nyxapp` package format instead)

## Phase 3 — Core OS runtime
- [x] Project skeleton, TypeScript configs, package manifests
- [x] Backend: Express API, auth (scrypt + signed sessions), rate limiting, validation
- [x] Backend: Postgres schema + migrations (users, sessions, devices, apps, installations, fs_files, jobs, meta)
- [x] Backend: device state persistence, session/device restore, VFS sync endpoints
- [x] Backend: app catalog + package hosting + publish validation + installations
- [x] Backend: sanitized web proxy, weather proxy, geocode proxy, SSRF guards
- [x] Backend: background job runner
- [x] Backend: demo package builder (`.nyxapp` zip archives)
- [x] Backend: durable encrypted snapshots (gzip + AES-256-GCM, scrypt-derived key, orphan commit to private repo `codekingibk/nyx-ios-emulator-state`, restored at boot when `users` is empty, auto-disabled when `DATABASE_URL` is set)
- [x] Frontend: VFS (IndexedDB) + sync engine
- [x] Frontend: boot manager, lock/unlock, power state, restart/shutdown/sleep
- [x] Frontend: OS store, settings, notifications, permissions, network, battery, clipboard, background scheduler
- [x] Frontend: app manager (lifecycle, install/uninstall/update, package runtime in sandboxed iframe)
- [x] Frontend: window/multitasking manager + app switcher
- [x] Frontend: device models, frame, scaling, orientation, status bar, home indicator
- [x] Frontend: gesture layer (tap, long press, drag, swipes, edge gestures, hardware buttons)
- [~] Frontend: Home screen — pages (24 icons/page) with swipe, 4-icon dock, long-press / right-click context menu (Remove from Home Screen, Delete App with confirm), Spotlight. **No folders, no drag-to-reorder, no jiggle/edit mode**
- [x] Frontend: Control Centre, Notification Centre, Spotlight search, incoming call simulation (keypad dialer + in-call overlay; no real incoming-call push event)

## Phase 4 — Applications
- [x] Calculator, Clock, Notes, Reminders, Calendar, Contacts
- [x] Phone (keypad, in-call UI, recents; simulated call overlay, no real telephony)
- [x] Messages (threads, auto-replies in background, badges)
- [x] Mail (folders, compose, simulated replies)
- [~] Safari — reader proxy via `/api/proxy` with HMAC token + SSRF guard, back/forward history stack, favorites, in-memory recently visited. **No tabs or bookmarks; scripts/cookies stripped**
- [x] Photos + Camera (real webcam when available, virtual fallback, DCIM storage)
- [x] Files (VFS browser, upload, folders, preview)
- [x] Music (WebAudio synth engine, background playback)
- [x] Weather (Open-Meteo via backend, offline simulation)
- [~] Maps (Leaflet + OSM tiles, search via backend geocoding, drop pin + reverse geocode, copy coordinates, center). **No directions/route line**
- [x] App Store (catalog, install/update/remove, sideload, native IPA note)
- [~] Settings — root + **13 subpages**: Device, General, Display & Brightness, Wallpaper, Sounds & Haptics, Network, Battery, Notifications, Privacy & Security, Passcode, Sessions, Sync & Storage, Developer; all wired to real state + persistence (original plan said 15 sections)
- [x] Third-party demo packages built as `.nyxapp`: Focus Timer `com.nyx.focus` 1.1.0, Habits `com.nyx.habits` 1.0.0, Sketchpad `com.nyx.sketchpad` 1.2.0, Tic-Tac-Toe `com.nyx.tictactoe` 1.0.0, Unit Converter `com.nyx.unitconvert` 2.0.1

## Phase 5 — Integration
- [x] Frontend ↔ backend auth, device state sync, VFS sync, catalog, proxy
- [x] Offline/reconnect handling implemented (local-first cache, optimistic `baseRevision` 409 pull+retry, exponential backoff 3 s → 30 s, periodic bootstrap, status indicator)
- [~] Offline → recovery path exercised in code and covered indirectly, but not explicitly E2E-tested in the browser with the backend stopped
- [x] Session restoration across refresh and across browsers/devices (fresh-context restore E2E, 3 viewports)
- [x] Fresh-browser restore of store-installed packages: bytes re-downloaded from catalog, version + sha256 verified, re-cached in IndexedDB. Sideloaded packages are browser-local by design (recovery screen points to Settings → Developer)
- [x] Package runtime reserves the status-bar strip (`html { padding-top: 54/48/24px }` per device cutout) and follows OS `data-theme`

## Phase 6 — Testing
- [x] Backend API tests: 25/25 passing (auth, isolation, state sync, packages, publish, rate limits, SSRF guards)
- [x] Frontend E2E (`interact.mjs`): **25/25 steps**, 0 console errors/warnings, 0 page errors, 0 failed requests — all built-in app flows, permissions, Settings subpages, passcode flow, Control Centre, Notification Centre, Spotlight, app switcher, package runtime, reload persistence
- [x] App install from App Store, launch, package runtime, data persistence, uninstall
- [~] Gestures verified: bottom-edge home swipe, status-bar drag → Control Centre / Notification Centre, app switcher, icon long-press context menu. **App icon drag/reorder not implemented** (context menu instead)
- [x] Files/app data persistence across reload and across fresh browser contexts (notes, calendar event, alarm, wallpaper, 9 photos, Focus package via VFS sync)
- [x] Session restoration from backend in fresh browser contexts (`restore.mjs` 3/3: 1400×900, mobile 390×844, 1920×1080; 0 issues)
- [x] Auth gate and single-owner data isolation (backend tests; production login gate verified)
- [x] Desktop + mobile viewport checks: device fits at 390×844 (378×793, 0 overflow), 1400×900, 1920×1080; screenshots inspected locally and in production

## Phase 7 — Deployment
- [x] GitHub repo `codekingibk/nyx-ios-emulator` created and pushed (`main`)
- [~] Render Postgres **not** created (Render free-tier one-DB limit; `peoples-choice-db` belongs to another project and was left untouched). Replaced by PGlite + encrypted snapshot repo. Schema migrations still run against real Postgres engine (PGlite); switching to managed Postgres requires only `DATABASE_URL`
- [x] Private state repo `codekingibk/nyx-ios-emulator-state` holds the encrypted snapshot (`snapshot.enc`, single-commit history)
- [x] Render backend service live: `nyx-ios-emulator-api` (`srv-dcnk2mec6qcc73dlik20`), `https://nyx-ios-emulator-api.onrender.com`, deploy `dep-dcnkuh59fdbs73eb5es0` live, health `persistence: pglite+encrypted-snapshot`, autoDeploy from GHCR image built by GitHub Actions
- [x] Vercel frontend project live: `nyx-ios-emulator` (`prj_tzG1ckC95szBIwcY9Yxun5VO33Qn`), deployment `dpl_FLX6sD37ZZ1z3nAC8voHuCFdusbt` READY, aliases `nyx-ios-emulator.vercel.app` + project alias, API rewrites to Render + `/(.*)` SPA fallback
- [x] Vercel Web Analytics + Speed Insights mounted PROD-gated in `client/src/App.tsx`; disclosed on `/privacy`; `window.va` & `window.si` functions in prod; both scripts 200
- [x] Production HTTP checks all 200: `/`, `/privacy`, `/some/deep/link`, `/robots.txt`, `/sitemap.xml`, `/_vercel/insights/script.js`, `/_vercel/speed-insights/script.js`, `/api/health` via rewrite
- [x] Production browser E2E (`prod-verify.mjs`): **7/7 steps** — privacy deep link with analytics disclosure, unknown deep link SPA render, robots/sitemap, login → home (18 icons), Settings → Sync & Storage shows `pglite+encrypted-snapshot`, reload session restore, analytics beacons (insights ×4, speed-insights ×3, all 200). 1 benign `net::ERR_ABORTED` on speed-insights script during test navigation
- [~] Production E2E did not run an app-store install or package launch (verified locally on the same client build behaviour; production login/home/settings/reload exercised)
- [x] Docs written: `README.md`, `ARCHITECTURE.md`, this checklist

## Known limitations (unchanged from reality)
- Native iOS / `.ipa` execution is impossible in a browser; `.nyxapp` packages run in `sandbox="allow-scripts"` iframes via the `window.nyx` bridge
- Render free tier cold starts (~50–60 s); first login may need one retry
- Snapshot debounce 8 s + shutdown flush; hard kills can lose the last few seconds server-side (browser copy re-pushes on reconnect)
- No folders/drag-reorder on Home; Safari has no tabs/bookmarks; Maps has no directions; sideloaded packages are browser-local; Vercel frontend deploys are manual CLI
