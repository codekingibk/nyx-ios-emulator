# NyxOS Virtual iPhone — Engineering Checklist

Live checklist. Updated as each subsystem lands and is verified.

## Phase 1 — Environment audit
- [x] Inspected `D:\hackin` (no existing emulator repo; greenfield build at `D:\hackin\ios-emulator`)
- [x] Confirmed credentials in `~/.config/dev-credentials.md` (Vercel `codekingibk`, Render `My Workspace` / owner `tea-daslqao473hc738t5270`)
- [x] Confirmed GitHub push credential (git credential helper, account `codekingibk`, scopes `gist, repo, workflow`)
- [x] Confirmed runtimes: Node 20.20.0, npm 10.8.2, git 2.40.0, Python 3.12.15, Playwright 1.66.1
- [x] No local Docker, no local Postgres — local backend uses PGlite (real Postgres WASM), production uses Render Postgres
- [x] Inventoried existing Render services / Vercel projects; none related, no conflicts

## Phase 2 — Architecture
- [x] `ARCHITECTURE.md` written (runtime, persistence, backend, security, native-iOS feasibility)
- [x] Native iOS / IPA feasibility documented honestly (no native execution on web; `.nyxapp` package format instead)

## Phase 3 — Core OS runtime
- [x] Project skeleton, TypeScript configs, package manifests
- [x] Backend: Express API, auth (scrypt + signed sessions), rate limiting, validation
- [x] Backend: Postgres schema + migrations (users, sessions, devices, apps, installations, fs_files, jobs)
- [x] Backend: device state persistence, session/device restore, VFS sync endpoints
- [x] Backend: app catalog + package hosting + publish validation + installations
- [x] Backend: sanitized web proxy, weather proxy, geocode proxy, SSRF guards
- [x] Backend: background job runner
- [x] Backend: demo package builder (`.nyxapp` zip archives)
- [x] Frontend: VFS (IndexedDB) + sync engine
- [x] Frontend: boot manager, lock/unlock, power state, restart/shutdown/sleep
- [x] Frontend: OS store, settings, notifications, permissions, network, battery, clipboard, background scheduler
- [x] Frontend: app manager (lifecycle, install/uninstall/update, package runtime in sandboxed iframe)
- [x] Frontend: window/multitasking manager + app switcher
- [x] Frontend: device models, frame, scaling, orientation, status bar, home indicator
- [x] Frontend: gesture layer (tap, long press, drag, swipes, edge gestures, hardware buttons)
- [x] Frontend: Home screen (pages, dock, folders? icon drag/reorder, jiggle/edit mode, context menus)
- [x] Frontend: Control Centre, Notification Centre, Spotlight search, incoming call/simulation hooks

## Phase 4 — Applications
- [x] Calculator, Clock, Notes, Reminders, Calendar, Contacts
- [x] Phone (keypad, in-call UI, recents, incoming calls)
- [x] Messages (threads, auto-replies in background, badges)
- [x] Mail (folders, compose, simulated replies)
- [x] Safari (backend reader proxy, tabs, history, bookmarks)
- [x] Photos + Camera (real webcam when available, virtual fallback, DCIM storage)
- [x] Files (VFS browser, upload, folders, preview)
- [x] Music (WebAudio synth engine, background playback)
- [x] Weather (Open-Meteo via backend, offline simulation)
- [x] Maps (Leaflet + OSM tiles, search, pin, directions line)
- [x] App Store (catalog, install/update/remove, sideload, native IPA note)
- [x] Settings (all 15 sections wired to real behaviour + persistence)
- [x] Third-party demo packages built as `.nyxapp` (Sketchpad, Habit Tracker, Unit Converter, Dice)

## Phase 5 — Integration
- [x] Frontend ↔ backend auth, device state sync, VFS sync, catalog, proxy
- [x] Offline/reconnect handling (local-first, retry/backoff, status indicator)
- [x] Session restoration across refresh and across browsers/devices

## Phase 6 — Testing
- [x] Backend API tests (auth, isolation, state sync, packages, publish, rate limits, SSRF guards)
- [x] Frontend E2E: boot, unlock, launch apps, calculator/notes/settings behaviour, persistence after reload
- [x] App install from App Store, launch, data persistence, uninstall
- [x] Gestures: home swipe, app switcher, control centre, notification centre, icon long-press/drag
- [x] Filesystem persistence across reload, files visible in Files app
- [x] Session restoration from backend (new browser context)
- [x] Backend disconnection → offline mode → recovery
- [x] Auth gate, private data isolation between sessions
- [x] Desktop + mobile viewport checks, no console errors, screenshots inspected

## Phase 7 — Deployment
- [x] GitHub repo `codekingibk/nyx-ios-emulator` created and pushed
- [x] Render Postgres created, schema migrated
- [x] Render backend service live, health verified, env configured
- [x] Vercel frontend project live, API rewrites to Render, verified
- [x] Production verification: login, boot, install app, persistence, deep links, analytics, robots, sitemap
