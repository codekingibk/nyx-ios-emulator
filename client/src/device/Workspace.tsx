import { useEffect, useState } from 'react';
import { Icon } from '../render';
import { getModel, OS_VERSION, PLATFORM_VERSION } from '../lib/devices';
import { cx, timeAgo } from '../lib/util';
import { useOS } from '../os/store';
import { DeviceFrame } from './DeviceFrame';
import { BrandMark, LoginScreen } from './LoginScreen';
import { Screen } from './Screen';

function usePathname(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}

function PrivacyPage() {
  const back = (e: React.MouseEvent) => {
    e.preventDefault();
    window.history.pushState({}, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  return (
    <div className="legal-page">
      <div className="legal-card">
        <a href="/" className="legal-back" onClick={back}>
          <Icon name="back" size={16} /> Back to NyxOS
        </a>
        <h1>Privacy Policy</h1>
        <p className="legal-meta">NyxOS Virtual iPhone · Last updated 26 December 2026</p>

        <h2>What this is</h2>
        <p>
          NyxOS Virtual iPhone is a private, single-owner web application. It simulates an iPhone inside your browser. There is exactly one account — the owner — and no public sign-up. The owner passcode is required to boot the device.
        </p>

        <h2>What we store</h2>
        <ul>
          <li><strong>Account &amp; sessions:</strong> a scrypt hash of the owner passcode, plus session records (random token hash, user agent, IP address, timestamps, expiry) so you can review and revoke signed-in browsers.</li>
          <li><strong>Device state:</strong> your virtual device's settings, home screen layout, permissions, installed package metadata, notes, messages, calendar events, reminders, mail, contacts and other app data you create inside the emulator.</li>
          <li><strong>Virtual files:</strong> files you create in the sandbox (<code>/var/mobile</code>), including photos captured in the emulator, synced to your backend (12 MB quota).</li>
          <li><strong>App packages:</strong> <code>.nyxapp</code> packages you install or publish to your private catalog.</li>
          <li><strong>Local browser storage:</strong> IndexedDB (files, installed package bundles) and localStorage (session token, cached device state) on this device so the emulator keeps working offline.</li>
          <li><strong>Durable snapshots:</strong> when running without a managed database, an encrypted (AES-256-GCM) and gzipped snapshot of the backend database is written to a private GitHub repository owned by the operator.</li>
        </ul>

        <h2>Third-party processors</h2>
        <ul>
          <li><strong>Vercel</strong> hosts the web frontend and processes standard request logs (IP address, user agent) to deliver and protect the site.</li>
          <li><strong>Render</strong> hosts the API backend and its logs.</li>
          <li><strong>GitHub</strong> hosts the source code and the private encrypted snapshot repository.</li>
          <li><strong>Open-Meteo</strong> receives the latitude/longitude of places you search or view in Weather. <strong>OpenStreetMap / Nominatim</strong> receives map tile requests and place searches from Maps. <strong>DuckDuckGo</strong> receives search queries typed in Safari's address bar. Web pages you open in Safari are fetched through the backend proxy, which strips scripts and blocks private network addresses.</li>
        </ul>

        <h2>Analytics</h2>
        <p>
          In production this site uses <strong>Vercel Web Analytics</strong> and <strong>Vercel Speed Insights</strong>. They are cookieless and aggregate: they record page views, referrers, country, device type and Core Web Vitals measurements. They do not use cookies, do not build a cross-site profile, and are not used for advertising. Analytics and Speed Insights are only loaded in production builds.
        </p>

        <h2>Camera, microphone and location</h2>
        <p>
          The Camera app can request your device camera via the browser (<code>getUserMedia</code>) and captures stay on your device — they are saved into the emulator's virtual photo library, which syncs to your backend like any other file. The simulated Phone app does not access the microphone or place real calls. Location is chosen manually in Weather and Maps; the emulator never reads GPS coordinates.
        </p>

        <h2>Retention &amp; deletion</h2>
        <p>
          Data stays until you delete it. You can uninstall apps, delete files in the Files app, clear notifications, revoke sessions in Settings, or sign out. To erase everything on the backend, delete the device in Settings → Developer or clear app data; sessions expire after 30 days and can be revoked at any time.
        </p>

        <h2>Contact</h2>
        <p>
          This is a personal project operated by the owner of the deployment. For privacy requests, use the repository linked from the project page.
        </p>
      </div>
    </div>
  );
}

function SyncChip() {
  const sync = useOS((s) => s.sync);
  const label =
    sync.status === 'synced'
      ? 'Synced'
      : sync.status === 'syncing'
        ? 'Syncing…'
        : sync.status === 'offline'
          ? 'Offline · saved locally'
          : sync.status === 'error'
            ? 'Sync error'
            : 'Connecting…';
  const tone = sync.status === 'synced' ? 'ok' : sync.status === 'syncing' ? 'busy' : sync.status === 'error' ? 'err' : 'warn';
  return (
    <div className={cx('sync-chip', `sync-${tone}`)} title={sync.error || undefined} data-testid="sync-chip" data-status={sync.status}>
      <span className="sync-dot" />
      <span>{label}</span>
      {sync.status === 'synced' && sync.lastSyncAt && <em>· {timeAgo(sync.lastSyncAt)}</em>}
      {sync.status === 'syncing' && <span className="spinner" style={{ width: 11, height: 11 }} />}
    </div>
  );
}

function Studio() {
  const model = useOS((s) => s.model);
  const deviceName = useOS((s) => s.deviceName);
  const m = getModel(model);
  return (
    <div className="studio">
      <div className="studio-bg" aria-hidden="true" />
      <aside className="studio-brand">
        <div className="studio-logo">
          <BrandMark size={46} />
          <div>
            <div className="studio-name">NyxOS</div>
            <div className="studio-tag">Virtual iPhone</div>
          </div>
        </div>
        <h1 className="studio-headline">
          A real little OS,
          <br />
          living in your browser.
        </h1>
        <p className="studio-copy">
          Boot it, unlock it, install apps, take photos, write notes, browse safely. Every change is saved to your private backend and restored on any browser you sign in from.
        </p>
        <div className="studio-meta">
          <div className="studio-meta-row">
            <span>Device</span>
            <strong>
              {deviceName} · {m.name}
            </strong>
          </div>
          <div className="studio-meta-row">
            <span>System</span>
            <strong>
              {OS_VERSION} · iOS {PLATFORM_VERSION} platform
            </strong>
          </div>
          <div className="studio-meta-row">
            <span>Sync</span>
            <SyncChip />
          </div>
        </div>
        <ul className="studio-tips">
          <li>
            <Icon name="down" size={15} /> Swipe down from the top-right for Control Centre, top-left for notifications
          </li>
          <li>
            <Icon name="up" size={15} /> Swipe up from the bottom edge to go home; repeat on Home for the app switcher
          </li>
          <li>
            <Icon name="search" size={15} /> Swipe down on Home (or tap Search) for Spotlight
          </li>
          <li>
            <Icon name="device" size={15} /> Use the side button to sleep/wake, or Control Centre → power for restart / power off
          </li>
        </ul>
        <div className="studio-links">
          <a href="/privacy" onClick={(e) => { e.preventDefault(); window.history.pushState({}, '', '/privacy'); window.dispatchEvent(new PopStateEvent('popstate')); }}>
            Privacy Policy
          </a>
          <a href="https://github.com/codekingibk/nyx-ios-emulator" target="_blank" rel="noreferrer noopener">
            Source
          </a>
        </div>
      </aside>
      <main className="studio-stage">
        <DeviceFrame>
          <Screen />
        </DeviceFrame>
        <div className="studio-caption">
          <span className="studio-caption-model">{m.name}</span>
          <span>
            {m.width} × {m.height} pt · {m.chip}
          </span>
        </div>
      </main>
    </div>
  );
}

export function Workspace() {
  const path = usePathname();
  const hydrated = useOS((s) => s.hydrated);
  const status = useOS((s) => s.sync.status);

  useEffect(() => {
    document.title = path === '/privacy' ? 'Privacy Policy · NyxOS Virtual iPhone' : 'NyxOS · Virtual iPhone';
  }, [path]);

  if (path === '/privacy') return <PrivacyPage />;
  if (!hydrated) {
    return (
      <div className="app-boot-splash">
        <BrandMark size={56} />
        <span className="spinner" />
        <span>Waking your iPhone…</span>
      </div>
    );
  }
  if (status === 'unauthenticated') return <LoginScreen />;
  return <Studio />;
}
