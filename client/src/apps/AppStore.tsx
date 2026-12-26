import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Icon } from '../render';
import { api } from '../lib/api';
import type { CatalogApp, PackageMeta } from '../lib/types';
import { cx, formatBytes, svgToDataUrl } from '../lib/util';
import {
  compareVersions,
  formatError,
  installFromCatalog,
  openApp,
  PERMISSION_LABELS,
  publishPackageBytes,
  sideloadFile,
  uninstallApp,
} from '../os/os';
import { getPackage } from '../os/pkgStore';
import { BUILTIN_IDS, BUILTIN_NAMES, useOS } from '../os/store';
import {
  AppRoot,
  Confirm,
  EmptyState,
  IconButton,
  LargeTitle,
  PillButton,
  ScreenModal,
  Scroll,
  SearchField,
  Segmented,
  Spinner,
} from './shared';

const STORE_TABS: Array<{ value: 'discover' | 'installed' | 'developer'; label: string }> = [
  { value: 'discover', label: 'Discover' },
  { value: 'installed', label: 'Installed' },
  { value: 'developer', label: 'Developer' },
];

function TileIcon({ icon, accent, name, size }: { icon: string; accent: string; name: string; size: number }) {
  const trimmed = (icon || '').trim();
  const url = trimmed.startsWith('<svg') ? svgToDataUrl(trimmed) : trimmed.startsWith('data:image/') ? trimmed : null;
  const radius = Math.round(size * 0.225);
  if (url) {
    return (
      <img
        className="store-icon"
        src={url}
        alt=""
        width={size}
        height={size}
        draggable={false}
        style={{ width: size, height: size, borderRadius: radius }}
      />
    );
  }
  return (
    <span
      className="store-icon store-icon-letter"
      style={{ width: size, height: size, borderRadius: radius, background: `linear-gradient(165deg, ${accent || '#0a84ff'}, #1c1c1e)` }}
      aria-hidden="true"
    >
      {(name || '?').slice(0, 1).toUpperCase()}
    </span>
  );
}

export default function AppStore() {
  const customApps = useOS((s) => s.customApps);
  const installJobs = useOS((s) => s.installJobs);
  const catalogTick = useOS((s) => s.catalogTick);
  const permissions = useOS((s) => s.permissions);

  const [catalog, setCatalog] = useState<CatalogApp[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'discover' | 'installed' | 'developer'>('discover');
  const [query, setQuery] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmUninstall, setConfirmUninstall] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [jobErrors, setJobErrors] = useState<Record<string, string>>({});

  const [devBusy, setDevBusy] = useState<string | null>(null);
  const [devMsg, setDevMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const sideloadRef = useRef<HTMLInputElement>(null);
  const publishFileRef = useRef<HTMLInputElement>(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.apps();
      setCatalog(Array.isArray(res.apps) ? res.apps : []);
      setLoadError(null);
    } catch (err) {
      setLoadError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog, catalogTick]);

  const toast = (text: string, kind: 'info' | 'success' | 'error' = 'info') => useOS.getState().pushToast(text, kind);

  const installedList = useMemo(() => Object.values(customApps).sort((a, b) => a.name.localeCompare(b.name)), [customApps]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    const list = catalog || [];
    if (!q) return list;
    return list.filter((a) => `${a.name} ${a.developer} ${a.category} ${a.tagline} ${a.description}`.toLowerCase().includes(q));
  }, [catalog, q]);

  const updateAvailable = (app: CatalogApp): boolean => {
    const inst = customApps[app.id];
    return !!inst && compareVersions(app.version, inst.version) > 0;
  };

  const install = async (app: CatalogApp) => {
    setJobErrors((prev) => {
      const next = { ...prev };
      delete next[app.id];
      return next;
    });
    try {
      const meta = await installFromCatalog(app.id);
      toast(`${meta.name} ${meta.version} installed`, 'success');
    } catch (err) {
      const msg = formatError(err);
      setJobErrors((prev) => ({ ...prev, [app.id]: msg }));
      toast(msg, 'error');
    }
  };

  const removeApp = async (id: string) => {
    setBusyId(id);
    try {
      const name = customApps[id]?.name || 'App';
      await uninstallApp(id);
      setConfirmUninstall(null);
      setDetailId((cur) => (cur === id ? null : cur));
      setJobErrors((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast(`${name} uninstalled`, 'info');
    } catch (err) {
      toast(formatError(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openInstalled = (id: string) => {
    setDetailId(null);
    openApp(id);
  };

  const onSideloadPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDevBusy('sideload');
    setDevMsg(null);
    try {
      const meta = await sideloadFile(file);
      setDevMsg({ kind: 'ok', text: `Installed ${meta.name} ${meta.version} (${formatBytes(meta.sizeBytes)}) from ${file.name}. It is now on your Home Screen.` });
      toast(`${meta.name} installed`, 'success');
    } catch (err) {
      setDevMsg({ kind: 'err', text: formatError(err) });
    } finally {
      setDevBusy(null);
    }
  };

  const onPublishFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDevBusy('publish-file');
    setDevMsg(null);
    try {
      const buf = await file.arrayBuffer();
      if (buf.byteLength > 1.6 * 1024 * 1024) throw new Error('Package is larger than 1.6 MB');
      const res = await publishPackageBytes(new Uint8Array(buf));
      setDevMsg({ kind: 'ok', text: `${res.created ? 'Published' : 'Updated'} ${res.name} ${res.version} in the catalog.` });
      toast(`${res.name} ${res.version} ${res.created ? 'published' : 'updated'}`, 'success');
      void loadCatalog();
    } catch (err) {
      setDevMsg({ kind: 'err', text: formatError(err) });
    } finally {
      setDevBusy(null);
    }
  };

  const publishInstalled = async (id: string) => {
    setDevBusy(`pub:${id}`);
    setDevMsg(null);
    try {
      const stored = await getPackage(id);
      if (!stored) throw new Error('Package bytes are not stored on this device. Sideload or download it again first.');
      const res = await publishPackageBytes(new Uint8Array(stored.bytes));
      setDevMsg({ kind: 'ok', text: `${res.created ? 'Published' : 'Updated'} ${res.name} ${res.version} in the catalog.` });
      toast(`${res.name} ${res.version} ${res.created ? 'published' : 'updated'}`, 'success');
      void loadCatalog();
    } catch (err) {
      setDevMsg({ kind: 'err', text: formatError(err) });
    } finally {
      setDevBusy(null);
    }
  };

  const renderAction = (app: CatalogApp, large = false): ReactNode => {
    const inst = customApps[app.id];
    const job = installJobs[app.id];
    const jobActive = !!job && job.status !== 'error';
    const working = busyId === app.id;
    if (jobActive) {
      return (
        <span className={cx('store-action store-action-job', large && 'store-action-lg')} role="status" data-testid={`appstore-job-${app.id}`}>
          <Spinner size={large ? 15 : 13} />
          {job!.status === 'downloading' ? 'Downloading…' : 'Installing…'}
        </span>
      );
    }
    if (!inst) {
      return (
        <button
          type="button"
          className={cx('store-get', large && 'store-action-lg')}
          data-testid={`appstore-get-${app.id}`}
          onClick={() => void install(app)}
        >
          GET
        </button>
      );
    }
    if (updateAvailable(app)) {
      return (
        <button
          type="button"
          className={cx('store-get store-update', large && 'store-action-lg')}
          data-testid={`appstore-update-${app.id}`}
          onClick={() => void install(app)}
        >
          UPDATE
        </button>
      );
    }
    return (
      <button
        type="button"
        className={cx('store-open', large && 'store-action-lg')}
        data-testid={`appstore-open-${app.id}`}
        onClick={() => openInstalled(app.id)}
      >
        OPEN
      </button>
    );
  };

  // ---- Detail modal source ----
  const detailCat = detailId ? catalog?.find((a) => a.id === detailId) || null : null;
  const detailInstalled: PackageMeta | null = detailId ? customApps[detailId] || null : null;
  const detail = detailCat
    ? {
        id: detailCat.id,
        name: detailCat.name,
        version: detailCat.version,
        developer: detailCat.developer,
        category: detailCat.category,
        tagline: detailCat.tagline,
        description: detailCat.description,
        accent: detailCat.accent,
        icon: detailCat.icon,
        permissions: detailCat.permissions || [],
        screenshots: detailCat.screenshots || [],
        sizeBytes: detailCat.sizeBytes,
      }
    : detailInstalled
      ? {
          id: detailInstalled.id,
          name: detailInstalled.name,
          version: detailInstalled.version,
          developer: detailInstalled.developer,
          category: detailInstalled.category,
          tagline: detailInstalled.tagline,
          description: detailInstalled.description,
          accent: detailInstalled.accent,
          icon: detailInstalled.icon,
          permissions: detailInstalled.permissions || [],
          screenshots: [] as string[],
          sizeBytes: detailInstalled.sizeBytes,
        }
      : null;

  const detailJob = detail ? installJobs[detail.id] : undefined;
  const detailJobError = detail ? jobErrors[detail.id] || (detailJob?.status === 'error' ? detailJob.error : null) : null;

  return (
    <AppRoot>
      <LargeTitle
        title="App Store"
        subtitle={
          catalog
            ? `${catalog.length} ${catalog.length === 1 ? 'package' : 'packages'} in the catalog · ${installedList.length} installed`
            : 'NyxOS package catalog'
        }
        right={<IconButton name="refresh" label="Reload catalog" onClick={() => void loadCatalog()} disabled={loading} />}
      />

      <div className="store-top">
        <Segmented value={tab} options={STORE_TABS} onChange={setTab} />
        {tab !== 'developer' && (
          <div className="store-search">
            <SearchField value={query} onChange={setQuery} placeholder={tab === 'discover' ? 'Search packages' : 'Search installed apps'} />
          </div>
        )}
      </div>

      {tab === 'discover' && (
        <Scroll className="store-scroll">
          {loading && !catalog && (
            <div className="store-loading">
              <Spinner size={24} />
              <span>Loading catalog…</span>
            </div>
          )}
          {loadError && !catalog && (
            <div className="store-error-wrap">
              <EmptyState icon="warning" title="Catalog Unavailable" text={loadError} />
              <PillButton onClick={() => void loadCatalog()}>Try Again</PillButton>
            </div>
          )}
          {catalog && (
            <>
              {loadError && (
                <div className="store-banner store-banner-error" role="alert">
                  <Icon name="warning" size={14} /> Showing the last loaded catalog · refresh failed: {loadError}
                </div>
              )}
              {!loading && filtered.length === 0 && (
                <EmptyState
                  icon="search"
                  title={catalog.length === 0 ? 'Catalog is Empty' : 'No Matching Packages'}
                  text={
                    catalog.length === 0
                      ? 'No .nyxapp packages are published yet. Use the Developer tab to sideload or publish one.'
                      : `Nothing in the catalog matches “${query.trim()}”.`
                  }
                />
              )}
              <div className="store-list">
                {filtered.map((app) => {
                  const inst = customApps[app.id];
                  const err = jobErrors[app.id] || (installJobs[app.id]?.status === 'error' ? installJobs[app.id]?.error : null);
                  return (
                    <div key={app.id} className="store-row" data-testid={`appstore-row-${app.id}`}>
                      <button type="button" className="store-row-main" onClick={() => setDetailId(app.id)} aria-label={`${app.name} details`}>
                        <TileIcon icon={app.icon} accent={app.accent} name={app.name} size={54} />
                        <span className="store-row-body">
                          <span className="store-row-top">
                            <span className="store-row-name">{app.name}</span>
                            {inst && <span className="store-badge">{updateAvailable(app) ? 'Update' : 'Installed'}</span>}
                          </span>
                          <span className="store-row-tag">{app.tagline || app.description || app.category}</span>
                          <span className="store-row-meta">
                            {app.developer} · {app.category} · v{app.version}
                            {inst ? ` · you have ${inst.version}` : ''}
                          </span>
                        </span>
                      </button>
                      <div className="store-row-action">{renderAction(app)}</div>
                      {err && (
                        <div className="store-row-err" role="alert">
                          {err}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="store-foot">
                Packages are `.nyxapp` archives — sandboxed HTML apps that run inside a script-only iframe with a narrow `window.nyx` bridge. They are not native iOS binaries and cannot run outside NyxOS.
              </div>
            </>
          )}
        </Scroll>
      )}

      {tab === 'installed' && (
        <Scroll className="store-scroll">
          <div className="group-header" style={{ paddingTop: 6 }}>
            Package Apps · {installedList.filter((a) => `${a.name} ${a.developer} ${a.category} ${a.tagline}`.toLowerCase().includes(q)).length}
          </div>
          {installedList.filter((a) => `${a.name} ${a.developer} ${a.category} ${a.tagline}`.toLowerCase().includes(q)).length === 0 && (
            <EmptyState
              icon="grid"
              title={installedList.length === 0 ? 'No Package Apps Installed' : 'No Matching Apps'}
              text={
                installedList.length === 0
                  ? 'Open Discover and tap GET on a package to install it. Installed packages appear on your Home Screen.'
                  : `None of your installed packages match “${query.trim()}”.`
              }
            />
          )}
          <div className="store-installed">
            {installedList
              .filter((a) => `${a.name} ${a.developer} ${a.category} ${a.tagline}`.toLowerCase().includes(q))
              .map((meta) => {
                const cat = catalog?.find((c) => c.id === meta.id);
                const updatable = !!cat && compareVersions(cat.version, meta.version) > 0;
                const job = installJobs[meta.id];
                const jobActive = !!job && job.status !== 'error';
                return (
                  <div key={meta.id} className="store-row" data-testid={`appstore-installed-${meta.id}`}>
                    <button type="button" className="store-row-main" onClick={() => setDetailId(meta.id)} aria-label={`${meta.name} details`}>
                      <TileIcon icon={meta.icon} accent={meta.accent} name={meta.name} size={50} />
                      <span className="store-row-body">
                        <span className="store-row-top">
                          <span className="store-row-name">{meta.name}</span>
                          <span className="store-badge">{meta.source === 'sideload' ? 'Sideloaded' : 'Store'}</span>
                        </span>
                        <span className="store-row-meta">
                          v{meta.version} · {meta.developer} · {formatBytes(meta.sizeBytes)}
                        </span>
                      </span>
                    </button>
                    <div className="store-row-action store-row-action-stack">
                      {jobActive ? (
                        <span className="store-action store-action-job" role="status">
                          <Spinner size={13} /> {job!.status === 'downloading' ? 'Downloading…' : 'Installing…'}
                        </span>
                      ) : (
                        <>
                          {updatable && cat && (
                            <button type="button" className="store-get store-update" onClick={() => void install(cat)} data-testid={`appstore-update-${meta.id}`}>
                              UPDATE
                            </button>
                          )}
                          <button type="button" className="store-open" onClick={() => openApp(meta.id)}>
                            OPEN
                          </button>
                        </>
                      )}
                    </div>
                    {(meta.source === 'sideload' || updatable) && (
                      <button
                        type="button"
                        className="store-row-uninstall"
                        aria-label={`Uninstall ${meta.name}`}
                        onClick={() => setConfirmUninstall(meta.id)}
                        disabled={busyId === meta.id}
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
          </div>

          <div className="group-header" style={{ paddingTop: 14 }}>
            Built-in Apps · {BUILTIN_IDS.length}
          </div>
          <div className="store-installed">
            {BUILTIN_IDS.map((id) => (
              <div key={id} className="store-row store-row-builtin">
                <div className="store-row-main store-row-static">
                  <span className="store-builtin-icon">
                    <Icon name="check" size={13} strokeWidth={2.4} />
                  </span>
                  <span className="store-row-body">
                    <span className="store-row-name">{BUILTIN_NAMES[id] || id}</span>
                    <span className="store-row-meta">Built-in system app · always available</span>
                  </span>
                </div>
                <div className="store-row-action">
                  <button type="button" className="store-open" onClick={() => openApp(id)}>
                    OPEN
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="store-foot">Built-in apps ship with NyxOS and cannot be uninstalled. Package apps are stored in IndexedDB on this device and synced as installed-app metadata in your device state.</div>
        </Scroll>
      )}

      {tab === 'developer' && (
        <Scroll className="store-scroll">
          <div className="store-dev-hero">
            <div className="store-dev-title">Build for NyxOS</div>
            <div className="store-dev-copy">
              A `.nyxapp` is a ZIP archive with a `manifest.json` and an `index.html`. Apps run sandboxed in an iframe with `allow-scripts` only and talk to NyxOS through the injected `window.nyx` bridge.
            </div>
          </div>

          {devMsg && (
            <div className={cx('store-dev-msg', devMsg.kind === 'err' ? 'err' : 'ok')} role={devMsg.kind === 'err' ? 'alert' : 'status'}>
              <Icon name={devMsg.kind === 'err' ? 'warning' : 'check'} size={15} />
              <span>{devMsg.text}</span>
            </div>
          )}

          <div className="group-header">Sideload</div>
          <div className="store-dev-card">
            <div className="store-dev-card-title">Install from a .nyxapp file</div>
            <div className="store-dev-card-copy">
              Packages are validated locally: reverse-DNS id, semver version, no external scripts, at most 60 files and 1.6 MB. Sideloaded apps are marked as such and run immediately.
            </div>
            <div className="store-dev-actions">
              <input
                ref={sideloadRef}
                type="file"
                accept=".nyxapp,application/zip"
                className="store-hidden-input"
                aria-hidden="true"
                tabIndex={-1}
                data-testid="appstore-sideload-input"
                onChange={(e) => void onSideloadPick(e)}
              />
              <PillButton onClick={() => sideloadRef.current?.click()} disabled={devBusy !== null}>
                {devBusy === 'sideload' ? <Spinner size={14} /> : <Icon name="upload" size={15} />}
                {devBusy === 'sideload' ? 'Installing…' : 'Choose .nyxapp File'}
              </PillButton>
            </div>
          </div>

          <div className="group-header">Publish to the Catalog</div>
          <div className="store-dev-card">
            <div className="store-dev-card-title">From a package installed on this device</div>
            <div className="store-dev-card-copy">
              Uploads the stored package bytes to your private catalog on the backend. A new id creates a listing; an existing id must use a higher version number. Publishing requires the owner session.
            </div>
            {installedList.length === 0 && <div className="store-dev-empty">No package apps are installed yet. Install or sideload one first.</div>}
            <div className="store-pub-list">
              {installedList.map((meta) => (
                <div key={meta.id} className="store-pub-row">
                  <TileIcon icon={meta.icon} accent={meta.accent} name={meta.name} size={36} />
                  <div className="store-pub-body">
                    <div className="store-pub-name">{meta.name}</div>
                    <div className="store-pub-meta">
                      {meta.id} · v{meta.version}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="store-pub-btn"
                    disabled={devBusy !== null}
                    onClick={() => void publishInstalled(meta.id)}
                    data-testid={`appstore-publish-${meta.id}`}
                  >
                    {devBusy === `pub:${meta.id}` ? <Spinner size={12} /> : <Icon name="rocket" size={14} />}
                    Publish
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="store-dev-card">
            <div className="store-dev-card-title">From a .nyxapp file</div>
            <div className="store-dev-card-copy">Publish a package straight from this computer without installing it first. The backend re-validates the manifest, permissions and SHA-256 before accepting it.</div>
            <div className="store-dev-actions">
              <input
                ref={publishFileRef}
                type="file"
                accept=".nyxapp,application/zip"
                className="store-hidden-input"
                aria-hidden="true"
                tabIndex={-1}
                data-testid="appstore-publish-input"
                onChange={(e) => void onPublishFile(e)}
              />
              <PillButton tone="gray" onClick={() => publishFileRef.current?.click()} disabled={devBusy !== null}>
                {devBusy === 'publish-file' ? <Spinner size={14} /> : <Icon name="rocket" size={15} />}
                {devBusy === 'publish-file' ? 'Publishing…' : 'Publish File'}
              </PillButton>
            </div>
          </div>

          <div className="group-header">Package Format</div>
          <div className="store-dev-docs">
            <div className="store-doc-block">
              <div className="store-doc-title">manifest.json</div>
              <pre className="store-doc-pre">{`{
  "id": "com.yourname.app",
  "name": "My App",
  "version": "1.0.0",
  "developer": "Your Name",
  "category": "Utilities",
  "tagline": "One line pitch",
  "description": "What it does",
  "accent": "#0a84ff",
  "icon": "<svg xmlns=… viewBox='0 0 64 64'>…</svg>",
  "permissions": ["notifications", "clipboard"]
}`}</pre>
            </div>
            <div className="store-doc-block">
              <div className="store-doc-title">index.html</div>
              <div className="store-doc-text">
                Self-contained HTML, CSS and inline JavaScript. External scripts are rejected. The runtime injects `window.nyx` before your scripts run.
              </div>
            </div>
            <div className="store-doc-block">
              <div className="store-doc-title">window.nyx bridge</div>
              <ul className="store-doc-list">
                <li>
                  <code>nyx.storage.get/set/remove(key)</code> — per-app JSON storage persisted in your VFS container
                </li>
                <li>
                  <code>nyx.notify(title, body, {'{'} tag {'}'})</code> — posts a notification (asks for permission first)
                </li>
                <li>
                  <code>nyx.clipboard.read()/write(text)</code> — clipboard access with permission
                </li>
                <li>
                  <code>nyx.files.read/write/list/remove(path)</code> — files inside the app&apos;s Documents folder
                </li>
                <li>
                  <code>nyx.permissions.request/status(name)</code> — request declared permissions
                </li>
                <li>
                  <code>nyx.system.info()</code> — device name, model, OS version, appearance, theme colours
                </li>
                <li>
                  <code>nyx.setTitle(title)</code>, <code>nyx.close()</code>, <code>nyx.vibrate(ms)</code>, <code>nyx.on(event, cb)</code>
                </li>
              </ul>
            </div>
            <div className="store-doc-block">
              <div className="store-doc-title">Limits</div>
              <div className="store-doc-text">
                1.6 MB archive · 60 files · 400 KB index.html · one index.html entry point · 12 MB shared sandbox storage for all app data. There is no native code execution: packages are web apps, not iOS binaries.
              </div>
            </div>
          </div>
          <div style={{ height: 8 }} />
        </Scroll>
      )}

      {/* ---- Detail modal ---- */}
      <ScreenModal open={!!detail} onClose={() => setDetailId(null)} title={detail ? 'App Details' : ''} full>
        {detail && (
          <div className="store-detail" data-testid="appstore-detail">
            <div className="store-detail-head">
              <TileIcon icon={detail.icon} accent={detail.accent} name={detail.name} size={82} />
              <div className="store-detail-headtext">
                <div className="store-detail-name">{detail.name}</div>
                <div className="store-detail-dev">{detail.developer}</div>
                <div className="store-detail-chips">
                  <span className="chip">{detail.category}</span>
                  <span className="chip">v{detail.version}</span>
                  <span className="chip">{formatBytes(detail.sizeBytes)}</span>
                </div>
              </div>
            </div>
            {detail.tagline && <div className="store-detail-tagline">{detail.tagline}</div>}

            <div className="store-detail-action">
              {detailCat ? (
                renderAction(detailCat, true)
              ) : (
                <button type="button" className="store-open store-action-lg" onClick={() => openInstalled(detail.id)}>
                  OPEN
                </button>
              )}
            </div>
            {detailJobError && (
              <div className="store-detail-err" role="alert">
                <Icon name="warning" size={14} /> {detailJobError}
              </div>
            )}
            {detailJob && detailJob.status === 'error' && !detailJobError && (
              <div className="store-detail-err" role="alert">
                <Icon name="warning" size={14} /> {detailJob.error || 'Install failed'}
              </div>
            )}

            {detail.screenshots.length > 0 && (
              <div className="store-shots">
                {detail.screenshots.map((src, i) => (
                  <img key={i} src={src} alt={`${detail.name} screenshot ${i + 1}`} draggable={false} />
                ))}
              </div>
            )}

            <div className="store-detail-section">
              <div className="store-detail-h">About</div>
              <div className="store-detail-desc">{detail.description || detail.tagline || 'No description provided.'}</div>
            </div>

            <div className="store-detail-section">
              <div className="store-detail-h">Information</div>
              <div className="store-detail-info">
                <div>
                  <span>Identifier</span>
                  <strong>{detail.id}</strong>
                </div>
                <div>
                  <span>Version</span>
                  <strong>
                    {detail.version}
                    {detailInstalled && detailInstalled.version !== detail.version ? ` (installed: ${detailInstalled.version})` : ''}
                  </strong>
                </div>
                <div>
                  <span>Size</span>
                  <strong>{formatBytes(detail.sizeBytes)}</strong>
                </div>
                <div>
                  <span>Source</span>
                  <strong>{detailInstalled ? (detailInstalled.source === 'sideload' ? 'Sideloaded .nyxapp' : 'NyxOS catalog') : 'NyxOS catalog'}</strong>
                </div>
                {detailInstalled && (
                  <div>
                    <span>Installed</span>
                    <strong>{new Date(detailInstalled.installedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</strong>
                  </div>
                )}
              </div>
            </div>

            <div className="store-detail-section">
              <div className="store-detail-h">Permissions</div>
              {detail.permissions.length === 0 ? (
                <div className="store-detail-desc">This app declares no permissions. Its sandbox still limits it to its own storage container.</div>
              ) : (
                <div className="store-perm-list">
                  {detail.permissions.map((p) => (
                    <div key={p} className="store-perm-row">
                      <span className="store-perm-icon">
                        <Icon name="key" size={14} />
                      </span>
                      <div>
                        <div className="store-perm-name">{PERMISSION_LABELS[p]?.label || p}</div>
                        <div className="store-perm-detail">
                          {PERMISSION_LABELS[p]?.detail || 'Declared in manifest'}
                          {detailInstalled && permissions[detail.id]?.[p] ? ` · currently ${permissions[detail.id][p]}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="store-detail-note">
                Permissions are requested at runtime with a system prompt. You can review or reset them in Settings → Privacy &amp; Security.
              </div>
            </div>

            {detailInstalled && (
              <div className="store-detail-section">
                <div className="store-detail-h">Manage</div>
                <div className="store-detail-manage">
                  <PillButton tone="gray" onClick={() => openInstalled(detail.id)}>
                    Open App
                  </PillButton>
                  <PillButton tone="danger" onClick={() => setConfirmUninstall(detail.id)} disabled={busyId === detail.id}>
                    <Icon name="trash" size={15} /> Uninstall
                  </PillButton>
                </div>
                <div className="store-detail-note">
                  Uninstalling deletes the package bytes and its data container (`/var/mobile/Containers/Data/Application/{detail.id}`) and removes the icon from your Home Screen.
                </div>
              </div>
            )}
          </div>
        )}
      </ScreenModal>

      <Confirm
        open={!!confirmUninstall}
        title={`Uninstall ${confirmUninstall ? customApps[confirmUninstall]?.name || 'this app' : 'this app'}?`}
        message="The app, its package bytes and its sandboxed data will be removed from this device. You can download it again from the catalog later."
        confirmLabel="Uninstall"
        destructive
        onCancel={() => setConfirmUninstall(null)}
        onConfirm={() => confirmUninstall && void removeApp(confirmUninstall)}
      />
    </AppRoot>
  );
}
