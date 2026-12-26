import { useState } from 'react';
import { Icon } from '../render';
import { downloadBlob, formatBytes } from '../lib/util';
import { openApp } from '../os/os';
import { AppRoot, Confirm, EmptyState, LargeTitle, PillButton, useVfs } from './shared';

const DCIM = '/var/mobile/DCIM';

function formatStamp(ts: number): string {
  return new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function Photos() {
  const vfs = useVfs();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const files = vfs
    .list(DCIM)
    .filter((e) => e.type === 'file' && (e.mime || '').startsWith('image/'))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const selected = selectedPath ? files.find((f) => f.path === selectedPath) || null : null;

  const download = (path: string, name: string, mime: string) => {
    const bytes = vfs.readBytes(path);
    if (!bytes) return;
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    downloadBlob(name, buf, mime || 'application/octet-stream');
  };

  if (selected) {
    const src = vfs.dataUrl(selected.path);
    const name = selected.name;
    const mime = selected.mime || 'image/*';
    return (
      <AppRoot bleed className="photos-viewer">
        <div className="photos-viewer-top">
          <button
            type="button"
            className="photos-viewer-btn"
            onClick={() => {
              setSelectedPath(null);
              setShowInfo(false);
              setConfirmDelete(false);
            }}
            aria-label="Back to library"
          >
            <Icon name="back" size={21} strokeWidth={2.2} />
            <span>Library</span>
          </button>
          <div className="photos-viewer-name">{name}</div>
          <button
            type="button"
            className="photos-viewer-btn photos-viewer-icon"
            onClick={() => setShowInfo((v) => !v)}
            aria-label="Photo info"
            aria-pressed={showInfo}
          >
            <Icon name="info" size={19} />
          </button>
        </div>

        <div className="photos-viewer-stage" onDoubleClick={() => setShowInfo((v) => !v)}>
          {src ? <img src={src} alt={name} draggable={false} /> : <div className="photos-viewer-missing">This photo could not be loaded.</div>}
        </div>

        {showInfo && (
          <div className="photos-info" role="status">
            <div className="photos-info-title">{name}</div>
            <div className="photos-info-row">
              <span>Type</span>
              <strong>{mime.replace('image/', '').toUpperCase()}</strong>
            </div>
            <div className="photos-info-row">
              <span>Size</span>
              <strong>{formatBytes(selected.size)}</strong>
            </div>
            <div className="photos-info-row">
              <span>Date</span>
              <strong>{formatStamp(selected.updatedAt)}</strong>
            </div>
            <div className="photos-info-path">{selected.path}</div>
          </div>
        )}

        <div className="photos-viewer-bar">
          <button type="button" className="photos-viewer-btn" onClick={() => download(selected.path, name, mime)} aria-label="Download photo">
            <Icon name="download" size={19} />
            <span>Save</span>
          </button>
          <button
            type="button"
            className="photos-viewer-btn photos-viewer-danger"
            onClick={() => setConfirmDelete(true)}
            aria-label="Delete photo"
          >
            <Icon name="trash" size={19} />
            <span>Delete</span>
          </button>
        </div>

        <Confirm
          open={confirmDelete}
          title="Delete this photo?"
          message={`${name} will be removed from /var/mobile/DCIM and from your synced backup.`}
          confirmLabel="Delete Photo"
          destructive
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            vfs.remove(selected.path);
            setConfirmDelete(false);
            setShowInfo(false);
            setSelectedPath(null);
          }}
        />
      </AppRoot>
    );
  }

  return (
    <AppRoot>
      <LargeTitle title="Photos" subtitle={`${files.length} ${files.length === 1 ? 'photo' : 'photos'} · ${DCIM}`} />
      {files.length === 0 ? (
        <>
          <EmptyState icon="photos" title="No Photos Yet" text="Take a photo with the Camera app and it will show up here instantly." />
          <div className="photos-empty-action">
            <PillButton onClick={() => openApp('camera')}>
              <Icon name="camera" size={16} /> Open Camera
            </PillButton>
          </div>
        </>
      ) : (
        <div className="app-scroll photos-scroll">
          <div className="photos-grid">
            {files.map((f) => {
              const src = vfs.dataUrl(f.path);
              return (
                <button
                  key={f.path}
                  type="button"
                  className="photos-cell"
                  onClick={() => {
                    setSelectedPath(f.path);
                    setShowInfo(false);
                  }}
                  aria-label={`Open ${f.name}`}
                >
                  {src ? <img src={src} alt={f.name} loading="lazy" draggable={false} /> : <span className="photos-cell-broken">?</span>}
                </button>
              );
            })}
          </div>
          <div className="photos-footnote">Photos live in /var/mobile/DCIM and sync with your device backup. Tap a photo to view, save or delete it.</div>
        </div>
      )}
    </AppRoot>
  );
}
