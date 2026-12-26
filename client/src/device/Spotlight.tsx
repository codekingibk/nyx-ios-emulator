import { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon, BUILTIN_CATEGORIES, BUILTIN_META, Icon } from '../render';
import { openApp } from '../os/os';
import { useOS } from '../os/store';

export function Spotlight() {
  const homeOrder = useOS((s) => s.homeOrder);
  const customApps = useOS((s) => s.customApps);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useOS.setState({ spotlightOpen: false });
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const allIds = useMemo(() => {
    const ids = [...Object.keys(BUILTIN_META), ...Object.keys(customApps)];
    const ordered = [...homeOrder.filter((id) => ids.includes(id)), ...ids.filter((id) => !homeOrder.includes(id))];
    return [...new Set(ordered)];
  }, [homeOrder, customApps]);

  const q = query.trim().toLowerCase();
  const results = (q ? allIds.filter((id) => (BUILTIN_META[id]?.name || customApps[id]?.name || id).toLowerCase().includes(q) || (BUILTIN_META[id]?.category || customApps[id]?.category || '').toLowerCase().includes(q)) : allIds).slice(0, 9);

  const launch = (id: string) => {
    useOS.setState({ spotlightOpen: false });
    openApp(id);
  };

  return (
    <div
      className="spotlight"
      data-testid="spotlight"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) useOS.setState({ spotlightOpen: false });
      }}
    >
      <div className="spotlight-inner">
        <div className="spotlight-search">
          <Icon name="search" size={18} strokeWidth={2.2} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) launch(results[0]);
              if (e.key === 'Escape') useOS.setState({ spotlightOpen: false });
            }}
            placeholder="Search apps"
            aria-label="Spotlight search"
            spellCheck={false}
            autoComplete="off"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear">
              <Icon name="x" size={15} />
            </button>
          )}
          <button type="button" className="spotlight-cancel" onClick={() => useOS.setState({ spotlightOpen: false })}>
            Cancel
          </button>
        </div>

        <div className="spotlight-results">
          {results.length === 0 ? (
            <div className="spotlight-empty">No Results for “{query.trim()}”</div>
          ) : (
            <>
              <div className="spotlight-heading">{q ? 'Top Hits' : 'Applications'}</div>
              {results.map((id) => {
                const meta = BUILTIN_META[id];
                const ca = customApps[id];
                return (
                  <button key={id} type="button" className="spotlight-row" onClick={() => launch(id)}>
                    <AppIcon id={id} size={42} />
                    <span className="spotlight-row-text">
                      <span className="spotlight-row-name">{meta?.name || ca?.name || id}</span>
                      <span className="spotlight-row-sub">{meta ? `${BUILTIN_CATEGORIES[id] || meta.category} · Built-in` : `${ca?.category || 'App'} · ${ca?.version || ''}`}</span>
                    </span>
                    <Icon name="right" size={15} className="spotlight-row-chevron" />
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
