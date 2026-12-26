import { Component, Suspense, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { AppIcon, Icon } from '../render';
import { PillButton } from '../apps/shared';
import PackageRuntime from '../os/PackageRuntime';
import { APP_COMPONENTS } from '../os/appRegistry';
import { goHome, loadPackageHtml } from '../os/os';
import { useOS } from '../os/store';

class AppErrorBoundary extends Component<{ appId: string; children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[NyxOS] app crashed', this.props.appId, error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="app-crash">
          <div className="app-crash-icon">
            <Icon name="warning" size={34} />
          </div>
          <div className="app-crash-title">App crashed</div>
          <div className="app-crash-text">{this.state.error.message || 'An unexpected error occurred while running this app.'}</div>
          <div style={{ display: 'flex', gap: 10 }}>
            <PillButton tone="gray" onClick={() => this.setState({ error: null })}>
              Reopen
            </PillButton>
            <PillButton onClick={goHome}>Close</PillButton>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppLoading() {
  return (
    <div className="app-loading">
      <span className="spinner" />
    </div>
  );
}

function PackageApp({ appId }: { appId: string }) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'missing' | 'error'; html?: string; error?: string }>({ status: 'loading' });
  const version = useOS((s) => s.customApps[appId]?.version);
  const manifest = useOS((s) => s.customApps[appId]);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    loadPackageHtml(appId)
      .then((res) => {
        if (!alive) return;
        if (!res) setState({ status: 'missing' });
        else setState({ status: 'ready', html: res.html });
      })
      .catch((err) => alive && setState({ status: 'error', error: (err as Error).message }));
    return () => {
      alive = false;
    };
  }, [appId, version]);

  if (!manifest) {
    return (
      <div className="app-crash">
        <div className="app-crash-title">App not installed</div>
        <PillButton onClick={goHome}>Close</PillButton>
      </div>
    );
  }
  if (state.status === 'loading') {
    return (
      <div className="app-loading">
        <AppIcon id={appId} size={64} />
        <span className="spinner" />
      </div>
    );
  }
  if (state.status !== 'ready' || !state.html) {
    return (
      <div className="app-crash">
        <div className="app-crash-icon">
          <Icon name="warning" size={34} />
        </div>
        <div className="app-crash-title">Can’t open {manifest.name}</div>
        <div className="app-crash-text">
          {state.status === 'missing'
            ? manifest.source === 'sideload'
              ? 'Sideloaded packages stay on the browser that installed them. Open Settings › Developer on this browser and sideload the .nyxapp file again.'
              : 'The package bundle is not cached in this browser and could not be restored from the App Store catalog. Reinstall or update it from the App Store.'
            : state.error || 'The package could not be loaded.'}
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <PillButton tone="gray" onClick={goHome}>
            Close
          </PillButton>
          {manifest.source !== 'sideload' ? (
            <PillButton onClick={() => useOS.getState().openApp('appstore')}>App Store</PillButton>
          ) : (
            <PillButton onClick={() => useOS.getState().openApp('settings')}>Settings</PillButton>
          )}
        </div>
      </div>
    );
  }
  return <PackageRuntime appId={appId} html={state.html} manifest={manifest} />;
}

export function AppHost({ appId }: { appId: string }) {
  const Builtin = APP_COMPONENTS[appId];
  return (
    <AppErrorBoundary appId={appId} key={appId}>
      <div className="app-stage" data-app={appId}>
        {Builtin ? (
          <Suspense fallback={<AppLoading />}>
            <Builtin />
          </Suspense>
        ) : (
          <PackageApp appId={appId} />
        )}
      </div>
    </AppErrorBoundary>
  );
}
