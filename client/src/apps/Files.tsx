import { useRef, useState } from 'react';
import { Icon } from '../render';
import type { VfsEntry, VfsFile } from '../lib/types';
import { cx, downloadBlob, formatBytes } from '../lib/util';
import { useOS } from '../os/store';
import { FS_QUOTA_BYTES, MAX_FILE_BYTES } from '../os/VFS';
import { AppRoot, Confirm, EmptyState, IconButton, LargeTitle, PillButton, ScreenModal, Scroll, useVfs } from './shared';

const ROOT = '/var/mobile';

const TEXT_EXTS = ['txt', 'md', 'markdown', 'json', 'csv', 'log', 'ts', 'tsx', 'js', 'jsx', 'css', 'html', 'htm', 'xml', 'yml', 'yaml', 'ini', 'conf', 'svg'];

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path;
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

function isTextFile(mime: string | null, name: string): boolean {
  const m = (mime || '').toLowerCase();
  if (m.startsWith('text/') || m === 'image/svg+xml') return true;
  if (m === 'application/json' || m.endsWith('+json') || m.endsWith('+xml') || m === 'application/xml' || m === 'application/javascript') return true;
  return TEXT_EXTS.includes(extOf(name));
}

function mimeForName(name: string): string {
  switch (extOf(name)) {
    case 'md':
    case 'markdown':
      return 'text/markdown';
    case 'json':
      return 'application/json';
    case 'csv':
      return 'text/csv';
    case 'html':
    case 'htm':
      return 'text/html';
    case 'css':
      return 'text/css';
    case 'js':
      return 'text/javascript';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'text/plain';
  }
}

function stamp(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function uniqueDirPath(dir: string, name: string): string {
  let n = 1;
  let candidate = `${dir}/${name}`;
  while (vfsPathTaken(candidate)) {
    n++;
    candidate = `${dir}/${name} ${n}`;
  }
  return candidate;
}

// Filled at module level below from the hook instance; avoids prop drilling in helper.
let vfsPathTaken: (p: string) => boolean = () => false;

export default function Files() {
  const vfs = useVfs();
  vfsPathTaken = (p: string) => vfs.exists(p) || vfs.list(p).length > 0;

  const [cwd, setCwd] = useState(ROOT);
  const [history, setHistory] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileBody, setFileBody] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const entries = vfs.list(cwd);
  const usage = vfs.usage();
  const usedPct = Math.min(100, (usage.bytes / FS_QUOTA_BYTES) * 100);
  const rel = cwd.startsWith(`${ROOT}/`) ? cwd.slice(ROOT.length + 1).split('/') : [];

  const go = (path: string) => {
    if (path === cwd) return;
    setHistory((h) => [...h, cwd]);
    setCwd(path);
    setPreviewPath(null);
    setConfirmDelete(null);
  };

  const back = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setCwd(prev);
    setPreviewPath(null);
    setConfirmDelete(null);
  };

  const preview: VfsFile | null = previewPath ? vfs.get(previewPath) || null : null;
  const previewIsImage = preview ? (preview.mime || '').startsWith('image/') : false;
  const previewIsText = preview ? preview.encoding === 'utf8' || isTextFile(preview.mime, baseName(preview.path)) : false;
  const previewText = preview && previewIsText && !previewIsImage ? vfs.readText(preview.path) : null;
  const previewSrc = preview && previewIsImage ? vfs.dataUrl(preview.path) : null;

  const downloadFile = (f: VfsFile) => {
    const bytes = vfs.readBytes(f.path);
    if (!bytes) {
      useOS.getState().pushToast('File has no content to download', 'error');
      return;
    }
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    downloadBlob(baseName(f.path), buf, f.mime || 'application/octet-stream');
  };

  const toast = (text: string, kind: 'info' | 'success' | 'error' = 'info') => useOS.getState().pushToast(text, kind);

  const createFolder = () => {
    const name = folderName.trim();
    if (!name) {
      setFolderError('Enter a folder name.');
      return;
    }
    if (/[\\/]/.test(name)) {
      setFolderError('Folder names cannot contain / or \\.');
      return;
    }
    try {
      const path = uniqueDirPath(cwd, name);
      vfs.mkdir(path);
      setFolderOpen(false);
      setFolderName('');
      setFolderError(null);
      toast(`Created ${path.split('/').pop()}`, 'success');
    } catch (err) {
      setFolderError((err as Error).message || 'Could not create folder');
    }
  };

  const createTextFile = () => {
    const raw = fileName.trim() || 'Untitled.txt';
    if (/[\\/]/.test(raw)) {
      setFileError('File names cannot contain / or \\.');
      return;
    }
    const withExt = /\.[a-z0-9]{1,8}$/i.test(raw) ? raw : `${raw}.txt`;
    try {
      const path = vfs.uniquePath(cwd, withExt);
      vfs.writeText(path, fileBody, mimeForName(withExt));
      setNewFileOpen(false);
      setFileName('');
      setFileBody('');
      setFileError(null);
      setPreviewPath(path);
      toast(`Saved ${path.split('/').pop()}`, 'success');
    } catch (err) {
      setFileError((err as Error).message || 'Could not save file');
    }
  };

  const onUpload = async (files: FileList | null) => {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    let ok = 0;
    for (const file of list) {
      try {
        if (file.size > MAX_FILE_BYTES) {
          toast(`${file.name} is too large (max ${Math.round(MAX_FILE_BYTES / 1000)} KB per file)`, 'error');
          continue;
        }
        const buf = await file.arrayBuffer();
        const path = vfs.uniquePath(cwd, file.name || 'upload.bin');
        if (isTextFile(file.type, file.name)) {
          vfs.writeText(path, new TextDecoder().decode(buf), file.type || 'text/plain');
        } else {
          vfs.writeBytes(path, new Uint8Array(buf), file.type || 'application/octet-stream');
        }
        ok++;
      } catch (err) {
        toast(`${file.name}: ${(err as Error).message || 'upload failed'}`, 'error');
      }
    }
    if (ok > 0) toast(`${ok} ${ok === 1 ? 'file' : 'files'} uploaded to ${cwd}`, 'success');
  };

  const doDelete = (path: string) => {
    try {
      vfs.remove(path);
      toast(`Deleted ${path.split('/').pop()}`, 'info');
    } catch (err) {
      toast((err as Error).message || 'Could not delete', 'error');
    }
    if (previewPath && (previewPath === path || previewPath.startsWith(`${path}/`))) setPreviewPath(null);
    setConfirmDelete(null);
  };

  const confirmEntry: VfsEntry | VfsFile | null = confirmDelete ? vfs.get(confirmDelete) || null : null;
  const confirmName = confirmDelete?.split('/').pop() || '';

  return (
    <AppRoot>
      <LargeTitle
        title="Files"
        subtitle={cwd}
        right={<IconButton name="plus" label="Add files or folders" tone="accent" onClick={() => setAddOpen(true)} />}
      />

      <div className="files-crumbs">
        <button type="button" className="files-back" onClick={back} disabled={history.length === 0} aria-label="Back">
          <Icon name="back" size={18} strokeWidth={2.3} />
        </button>
        <div className="files-crumb-scroll">
          <button
            type="button"
            className={cx('files-crumb', rel.length === 0 && 'current')}
            onClick={() => {
              if (cwd === ROOT) return;
              setHistory((h) => [...h, cwd]);
              setCwd(ROOT);
            }}
          >
            <Icon name="folder" size={13} /> var/mobile
          </button>
          {rel.map((seg, i) => {
            const path = `${ROOT}/${rel.slice(0, i + 1).join('/')}`;
            const isLast = i === rel.length - 1;
            return (
              <span key={path} className="files-crumb-wrap">
                <Icon name="right" size={11} className="files-crumb-sep" />
                <button
                  type="button"
                  className={cx('files-crumb', isLast && 'current')}
                  onClick={() => {
                    if (path === cwd) return;
                    setHistory((h) => [...h, cwd]);
                    setCwd(path);
                  }}
                >
                  {seg}
                </button>
              </span>
            );
          })}
        </div>
      </div>

      <Scroll className="files-scroll">
        {entries.length === 0 && (
          <EmptyState
            icon="folder"
            title="This Folder is Empty"
            text="Tap + to create a folder or text file, or upload files from this computer. Uploads can be at most 2 MB each and share a 12 MB sandbox quota."
          />
        )}
        {entries.length > 0 && (
          <div className="files-list">
            {entries.map((e) => {
              const isDir = e.type === 'dir';
              const imgSrc = !isDir && (e.mime || '').startsWith('image/') ? vfs.dataUrl(e.path) : null;
              return (
                <button
                  key={e.path}
                  type="button"
                  className="files-row"
                  onClick={() => {
                    if (isDir) go(e.path);
                    else setPreviewPath(e.path);
                  }}
                >
                  {imgSrc ? (
                    <span className="files-thumb files-thumb-img">
                      <img src={imgSrc} alt="" draggable={false} />
                    </span>
                  ) : (
                    <span className={cx('files-thumb', isDir ? 'files-thumb-dir' : 'files-thumb-file')}>
                      <Icon name={isDir ? 'folder' : 'file'} size={21} strokeWidth={1.7} />
                    </span>
                  )}
                  <span className="files-row-body">
                    <span className="files-row-name">{e.name}</span>
                    <span className="files-row-sub">
                      {isDir ? `${vfs.list(e.path).length} ${vfs.list(e.path).length === 1 ? 'item' : 'items'}` : `${formatBytes(e.size)} · ${stamp(e.updatedAt)}`}
                    </span>
                  </span>
                  <span className="files-row-del" role="button" tabIndex={-1} aria-hidden="true" onClick={(ev) => { ev.stopPropagation(); setConfirmDelete(e.path); }}>
                    <Icon name="trash" size={15} />
                  </span>
                  <Icon name="right" size={14} className="row-chevron" strokeWidth={2.3} />
                </button>
              );
            })}
          </div>
        )}

        <div className="files-meter">
          <div className="files-meter-head">
            <span>Sandbox Storage</span>
            <strong>
              {formatBytes(usage.bytes)} of {formatBytes(FS_QUOTA_BYTES)}
            </strong>
          </div>
          <div className="files-meter-track">
            <i style={{ width: `${usedPct}%` }} />
          </div>
          <div className="files-meter-sub">
            {usage.files} {usage.files === 1 ? 'file' : 'files'} · {FS_QUOTA_BYTES / (1024 * 1024)} MB quota · max {Math.round(MAX_FILE_BYTES / 1000)} KB per file · synced to backend
          </div>
        </div>
      </Scroll>

      <input
        ref={uploadRef}
        type="file"
        multiple
        className="files-upload-input"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          void onUpload(e.target.files);
          e.target.value = '';
        }}
      />

      <ScreenModal open={addOpen} onClose={() => setAddOpen(false)} title="Add">
        <div className="files-add-list">
          <button
            type="button"
            className="files-add-opt"
            onClick={() => {
              setAddOpen(false);
              setFolderName('');
              setFolderError(null);
              setFolderOpen(true);
            }}
          >
            <span className="files-add-icon" style={{ background: '#0a84ff' }}>
              <Icon name="folder" size={18} />
            </span>
            <span>
              <strong>New Folder</strong>
              <em>Create a folder inside {cwd.split('/').pop()}</em>
            </span>
          </button>
          <button
            type="button"
            className="files-add-opt"
            onClick={() => {
              setAddOpen(false);
              setFileName('');
              setFileBody('');
              setFileError(null);
              setNewFileOpen(true);
            }}
          >
            <span className="files-add-icon" style={{ background: '#30d158' }}>
              <Icon name="file" size={18} />
            </span>
            <span>
              <strong>New Text File</strong>
              <em>Create a .txt, .md, .json or .html file</em>
            </span>
          </button>
          <button
            type="button"
            className="files-add-opt"
            onClick={() => {
              setAddOpen(false);
              uploadRef.current?.click();
            }}
          >
            <span className="files-add-icon" style={{ background: '#bf5af2' }}>
              <Icon name="upload" size={18} />
            </span>
            <span>
              <strong>Upload File</strong>
              <em>Pick files from this computer (max 2 MB each)</em>
            </span>
          </button>
        </div>
      </ScreenModal>

      <ScreenModal open={folderOpen} onClose={() => setFolderOpen(false)} title="New Folder">
        <form
          className="files-form"
          onSubmit={(e) => {
            e.preventDefault();
            createFolder();
          }}
        >
          <div className="form-field">
            <label className="form-label" htmlFor="files-folder-name">
              Folder name
            </label>
            <input
              id="files-folder-name"
              className="form-input"
              value={folderName}
              onChange={(e) => {
                setFolderName(e.target.value);
                setFolderError(null);
              }}
              placeholder="Projects"
              maxLength={60}
              autoFocus
            />
          </div>
          {folderError && (
            <div className="form-error" role="alert">
              {folderError}
            </div>
          )}
          <div className="form-actions">
            <PillButton tone="gray" onClick={() => setFolderOpen(false)}>
              Cancel
            </PillButton>
            <PillButton type="submit">Create Folder</PillButton>
          </div>
        </form>
      </ScreenModal>

      <ScreenModal open={newFileOpen} onClose={() => setNewFileOpen(false)} title="New Text File" full>
        <form
          className="files-form"
          onSubmit={(e) => {
            e.preventDefault();
            createTextFile();
          }}
        >
          <div className="form-field">
            <label className="form-label" htmlFor="files-file-name">
              File name
            </label>
            <input
              id="files-file-name"
              className="form-input"
              value={fileName}
              onChange={(e) => {
                setFileName(e.target.value);
                setFileError(null);
              }}
              placeholder="notes.txt"
              maxLength={80}
              autoFocus
            />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="files-file-body">
              Contents
            </label>
            <textarea
              id="files-file-body"
              className="form-input files-newfile-body"
              value={fileBody}
              onChange={(e) => setFileBody(e.target.value)}
              placeholder="Write something…"
            />
          </div>
          {fileError && (
            <div className="form-error" role="alert">
              {fileError}
            </div>
          )}
          <div className="files-form-note">Saved to {cwd}. The file is stored in the virtual filesystem and synced to your backend.</div>
          <div className="form-actions">
            <PillButton tone="gray" onClick={() => setNewFileOpen(false)}>
              Cancel
            </PillButton>
            <PillButton type="submit">Save File</PillButton>
          </div>
        </form>
      </ScreenModal>

      <ScreenModal open={!!preview} onClose={() => setPreviewPath(null)} title={preview ? baseName(preview.path) : 'Preview'} full>
        {preview && (
          <div className="files-preview">
            <div className="files-preview-stage">
              {previewIsImage && previewSrc ? (
                <img src={previewSrc} alt={baseName(preview.path)} draggable={false} />
              ) : previewText != null ? (
                <pre className="files-preview-text">{previewText.length > 24000 ? `${previewText.slice(0, 24000)}\n… (preview truncated)` : previewText || '(empty file)'}</pre>
              ) : (
                <div className="files-binary">
                  <Icon name="file" size={40} strokeWidth={1.3} />
                  <div className="files-binary-title">Binary file</div>
                  <div className="files-binary-sub">{formatBytes(preview.size)} · {preview.mime || 'application/octet-stream'}</div>
                </div>
              )}
            </div>
            <div className="files-preview-meta">
              <div>
                <span>Path</span>
                <strong>{preview.path}</strong>
              </div>
              <div>
                <span>Type</span>
                <strong>{preview.mime || 'unknown'}</strong>
              </div>
              <div>
                <span>Size</span>
                <strong>{formatBytes(preview.size)}</strong>
              </div>
              <div>
                <span>Modified</span>
                <strong>{stamp(preview.updatedAt)}</strong>
              </div>
            </div>
            <div className="files-preview-actions">
              <PillButton tone="gray" onClick={() => downloadFile(preview)}>
                <Icon name="download" size={15} /> Download
              </PillButton>
              <PillButton tone="danger" onClick={() => setConfirmDelete(preview.path)}>
                <Icon name="trash" size={15} /> Delete
              </PillButton>
            </div>
          </div>
        )}
      </ScreenModal>

      <Confirm
        open={!!confirmDelete}
        title={`Delete ${confirmName || 'item'}?`}
        message={
          confirmEntry?.type === 'dir' || (!confirmEntry && confirmDelete && vfs.list(confirmDelete).length > 0)
            ? 'This folder and everything inside it will be deleted from the virtual filesystem and your synced backup.'
            : 'This file will be deleted from the virtual filesystem and your synced backup.'
        }
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && doDelete(confirmDelete)}
      />
    </AppRoot>
  );
}
