import { useRef, useState, type FormEvent } from 'react';
import { Icon } from '../render';
import { api } from '../lib/api';
import { normalizeUrlInput } from '../lib/util';
import { formatError } from '../os/os';
import { AppRoot, EmptyState, useVfs } from './shared';

interface Favorite {
  title: string;
  url: string;
  glyph: string;
  from: string;
  to: string;
}

const FAVORITES: Favorite[] = [
  { title: 'Wikipedia', url: 'https://en.m.wikipedia.org/wiki/Main_Page', glyph: 'W', from: '#3b3b3b', to: '#111111' },
  { title: 'Hacker News', url: 'https://news.ycombinator.com', glyph: 'Y', from: '#ff7a18', to: '#e04a00' },
  { title: 'OpenStreetMap', url: 'https://www.openstreetmap.org', glyph: 'M', from: '#7fc97f', to: '#2b7a4b' },
  { title: 'MDN Web Docs', url: 'https://developer.mozilla.org', glyph: 'M', from: '#2f6bff', to: '#1039a8' },
  { title: 'Example', url: 'https://example.com', glyph: 'E', from: '#8e8e93', to: '#3a3a3c' },
  { title: 'DuckDuckGo', url: 'https://html.duckduckgo.com/html/', glyph: 'D', from: '#ff9f43', to: '#de5833' },
];

export default function Safari() {
  const [address, setAddress] = useState('');
  const [entries, setEntries] = useState<string[]>([]);
  const [pos, setPos] = useState(-1);
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);
  const vfs = useVfs();

  const current = pos >= 0 && pos < entries.length ? entries[pos] : null;
  const canBack = pos > 0;
  const canFwd = pos < entries.length - 1;

  const run = async (url: string, nextEntries: string[], nextPos: number) => {
    const my = ++reqRef.current;
    setAddress(url);
    setLoading(true);
    setError(null);
    try {
      const { token } = await api.proxyToken();
      if (my !== reqRef.current) return;
      setEntries(nextEntries);
      setPos(nextPos);
      setSrc(`/api/proxy?url=${encodeURIComponent(url)}&t=${encodeURIComponent(token)}`);
    } catch (err) {
      if (my !== reqRef.current) return;
      setLoading(false);
      setError(formatError(err));
      setEntries(nextEntries);
      setPos(nextPos);
      setSrc(null);
    }
  };

  const go = (raw: string) => {
    const url = normalizeUrlInput(raw);
    if (!url) return;
    const base = pos >= 0 ? entries.slice(0, pos + 1) : entries;
    void run(url, [...base, url], base.length);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(address);
  };

  const back = () => {
    if (!canBack) return;
    const i = pos - 1;
    void run(entries[i], entries, i);
  };

  const forward = () => {
    if (!canFwd) return;
    const i = pos + 1;
    void run(entries[i], entries, i);
  };

  const reload = () => {
    if (!current) return;
    void run(current, entries, pos);
  };

  const closePage = () => {
    reqRef.current++;
    setSrc(null);
    setLoading(false);
    setError(null);
    setAddress('');
  };

  return (
    <AppRoot>
      <div className="safari-bar">
        <button type="button" className="safari-nav" disabled={!canBack} onClick={back} aria-label="Back">
          <Icon name="back" size={20} strokeWidth={2.2} />
        </button>
        <button type="button" className="safari-nav" disabled={!canFwd} onClick={forward} aria-label="Forward">
          <Icon name="right" size={20} strokeWidth={2.2} />
        </button>
        <form className="safari-address" onSubmit={submit}>
          <Icon name={src ? 'lock' : 'search'} size={14} />
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Search or enter website"
            aria-label="Address or search"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            inputMode="url"
            enterKeyHint="go"
            data-testid="safari-address"
          />
          {src && (
            <button
              type="button"
              className="safari-clear"
              aria-label="Close page"
              onClick={() => {
                closePage();
              }}
            >
              <Icon name="x" size={13} strokeWidth={2.4} />
            </button>
          )}
        </form>
        <button type="button" className="safari-nav" onClick={reload} disabled={!current} aria-label="Reload">
          <Icon name="refresh" size={19} strokeWidth={2} />
        </button>
      </div>
      {loading && (
        <div className="safari-progress" aria-hidden="true">
          <span />
        </div>
      )}

      {src ? (
        <div className="safari-content">
          <iframe
            key={src}
            className="safari-frame"
            title="Safari web view"
            src={src}
            sandbox="allow-forms allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            onLoad={() => setLoading(false)}
            data-testid="safari-frame"
          />
        </div>
      ) : error ? (
        <div className="safari-error" role="alert">
          <EmptyState icon="warning" title="Couldn't load page" text={`${error} — check that you are online and the backend is running.`} />
          {current && (
            <button type="button" className="pill-btn pill-accent" onClick={reload}>
              Try again
            </button>
          )}
        </div>
      ) : (
        <div className="app-scroll safari-start">
          <div className="safari-start-title">Favorites</div>
          <div className="safari-fav-grid">
            {FAVORITES.map((f) => (
              <button key={f.url} type="button" className="safari-fav" onClick={() => go(f.url)}>
                <span className="safari-fav-tile" style={{ background: `linear-gradient(160deg, ${f.from}, ${f.to})` }}>
                  {f.glyph}
                </span>
                <span className="safari-fav-name">{f.title}</span>
              </button>
            ))}
          </div>

          {entries.length > 0 && (
            <>
              <div className="safari-start-title">Recently Visited</div>
              <div className="group">
                {entries
                  .map((u, i) => ({ u, i }))
                  .reverse()
                  .slice(0, 8)
                  .map(({ u, i }) => (
                    <button key={`${u}-${i}`} type="button" className="simple-row" onClick={() => go(u)}>
                      <span className="safari-recent-icon">
                        <Icon name="globe" size={17} />
                      </span>
                      <span className="simple-row-body">
                        <span className="simple-row-title">{u.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                        <span className="simple-row-sub">{new URL(u).hostname}</span>
                      </span>
                      <Icon name="right" size={14} className="row-chevron" />
                    </button>
                  ))}
              </div>
            </>
          )}

          <div className="safari-note">
            <div className="safari-note-head">
              <Icon name="lock" size={15} /> Private Relay Proxy
            </div>
            <p>
              Pages load through the NyxOS backend proxy: scripts, iframes and inline handlers are stripped, and private network addresses are blocked (SSRF protection). Cookie-based logins and script-driven sites will not work here.
            </p>
          </div>

          <div className="safari-file-hint">
            <Icon name="folder" size={15} />
            <span>
              Files in /var/mobile/Documents: {vfs.list('/var/mobile/Documents').filter((f) => f.type === 'file').length} — browse them in the Files app.
            </span>
          </div>
        </div>
      )}
    </AppRoot>
  );
}
