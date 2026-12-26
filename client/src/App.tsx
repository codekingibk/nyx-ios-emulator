import { useEffect } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { Workspace } from './device/Workspace';
import { initSync } from './os/Sync';

export default function App() {
  useEffect(() => {
    initSync();
  }, []);

  return (
    <>
      <Workspace />
      {import.meta.env.PROD && (
        <>
          <Analytics />
          <SpeedInsights />
        </>
      )}
    </>
  );
}
