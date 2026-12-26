import { useMemo, useState } from 'react';
import { timeAgo, uid } from '../lib/util';
import { AppRoot, Confirm, EmptyState, IconButton, LargeTitle, NavBar, SearchField, useAppData } from './shared';

interface Note {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
  pinned: boolean;
}

const APP_ID = 'com.nyx.notes';

function noteTitle(n: Note): string {
  const first = n.title.trim() || n.body.split('\n').find((l) => l.trim()) || '';
  return first.slice(0, 70) || 'New Note';
}

function notePreview(n: Note): string {
  const lines = n.body.split('\n').filter((l) => l.trim());
  const rest = n.title.trim() ? lines : lines.slice(1);
  return rest.join(' ').slice(0, 90) || 'No additional text';
}

export default function Notes() {
  const [notes, setNotes] = useAppData<Note[]>(APP_ID, 'notes.json', []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const sorted = useMemo(
    () => [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt),
    [notes],
  );
  const q = query.trim().toLowerCase();
  const visible = q ? sorted.filter((n) => `${n.title} ${n.body}`.toLowerCase().includes(q)) : sorted;
  const pinned = visible.filter((n) => n.pinned);
  const others = visible.filter((n) => !n.pinned);

  const createNote = () => {
    const now = Date.now();
    const note: Note = { id: uid('n_'), title: '', body: '', updatedAt: now, pinned: false };
    setNotes((prev) => [note, ...prev]);
    setEditingId(note.id);
    setQuery('');
  };

  const editing = editingId ? notes.find((n) => n.id === editingId) || null : null;

  if (editing) {
    const update = (patch: Partial<Note>) => {
      setNotes((prev) => prev.map((n) => (n.id === editing.id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
    };
    const remove = () => {
      setNotes((prev) => prev.filter((n) => n.id !== editing.id));
      setEditingId(null);
    };
    return (
      <AppRoot>
        <NavBar
          onBack={() => setEditingId(null)}
          title=""
          right={
            <>
              <IconButton
                name={editing.pinned ? 'star' : 'star'}
                label={editing.pinned ? 'Unpin note' : 'Pin note'}
                tone={editing.pinned ? 'accent' : 'plain'}
                onClick={() => update({ pinned: !editing.pinned })}
              />
              <IconButton name="trash" label="Delete note" tone="danger" onClick={() => setConfirmDelete(editing.id)} />
            </>
          }
        />
        <div className="note-editor">
          <div className="note-editor-date">{new Date(editing.updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
          <input
            className="note-editor-title"
            value={editing.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Title"
            aria-label="Note title"
            spellCheck
          />
          <textarea
            className="note-editor-body"
            value={editing.body}
            onChange={(e) => update({ body: e.target.value })}
            placeholder="Start writing…"
            aria-label="Note body"
            spellCheck
          />
        </div>
        <Confirm
          open={!!confirmDelete}
          title="Delete this note?"
          message="This note will be removed from all your synced devices."
          confirmLabel="Delete"
          destructive
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            setConfirmDelete(null);
            remove();
          }}
        />
      </AppRoot>
    );
  }

  return (
    <AppRoot>
      <LargeTitle
        title="Notes"
        subtitle={`${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`}
        right={<IconButton name="edit" label="New note" tone="accent" onClick={createNote} />}
      />
      <SearchField value={query} onChange={setQuery} placeholder="Search notes" />
      <div style={{ height: 10 }} />
      <div className="app-scroll">
        {notes.length === 0 && (
          <EmptyState icon="edit" title="No Notes" text="Tap the compose button to write your first note. Notes are stored in this app's sandbox and synced to your backend." />
        )}
        {notes.length > 0 && visible.length === 0 && <EmptyState icon="search" title="No Results" text={`Nothing matches “${query.trim()}”.`} />}
        {pinned.length > 0 && (
          <div className="notes-section">
            <div className="notes-section-title">Pinned</div>
            <div className="notes-card">
              {pinned.map((n) => (
                <button key={n.id} type="button" className="note-row" onClick={() => setEditingId(n.id)}>
                  <div className="note-row-title">{noteTitle(n)}</div>
                  <div className="note-row-line">
                    <span className="note-row-date">{timeAgo(n.updatedAt)}</span>
                    <span className="note-row-preview">{notePreview(n)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
        {others.length > 0 && (
          <div className="notes-section">
            {pinned.length > 0 && <div className="notes-section-title">Notes</div>}
            <div className="notes-card">
              {others.map((n) => (
                <button key={n.id} type="button" className="note-row" onClick={() => setEditingId(n.id)}>
                  <div className="note-row-title">{noteTitle(n)}</div>
                  <div className="note-row-line">
                    <span className="note-row-date">{timeAgo(n.updatedAt)}</span>
                    <span className="note-row-preview">{notePreview(n)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppRoot>
  );
}
