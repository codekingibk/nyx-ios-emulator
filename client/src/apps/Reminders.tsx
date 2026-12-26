import { useMemo, useState } from 'react';
import { Icon } from '../render';
import { cx, uid } from '../lib/util';
import { AppRoot, EmptyState, LargeTitle, useAppData } from './shared';

interface Reminder {
  id: string;
  text: string;
  done: boolean;
}

interface RList {
  id: string;
  name: string;
  color: string;
  items: Reminder[];
}

const APP_ID = 'com.nyx.reminders';

export default function Reminders() {
  const [lists, setLists] = useAppData<RList[]>(APP_ID, 'lists.json', []);
  const [selected, setSelected] = useState<string>('all');
  const [draft, setDraft] = useState('');
  const [showDone, setShowDone] = useState(true);

  const activeLists = selected === 'all' ? lists : lists.filter((l) => l.id === selected);
  const targetListId = selected !== 'all' ? selected : lists[0]?.id || null;

  const openCount = useMemo(() => lists.reduce((n, l) => n + l.items.filter((i) => !i.done).length, 0), [lists]);

  const addReminder = () => {
    const text = draft.trim();
    if (!text) return;
    if (!targetListId) {
      const id = uid('l_');
      setLists((prev) => [...prev, { id, name: 'Reminders', color: '#0a84ff', items: [{ id: uid('r_'), text, done: false }] }]);
      setDraft('');
      return;
    }
    setLists((prev) => prev.map((l) => (l.id === targetListId ? { ...l, items: [{ id: uid('r_'), text, done: false }, ...l.items] } : l)));
    setDraft('');
  };

  const toggleItem = (listId: string, itemId: string) => {
    setLists((prev) =>
      prev.map((l) => (l.id === listId ? { ...l, items: l.items.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i)) } : l)),
    );
  };

  const removeItem = (listId: string, itemId: string) => {
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, items: l.items.filter((i) => i.id !== itemId) } : l)));
  };

  const clearDone = () => {
    setLists((prev) => prev.map((l) => (activeLists.some((a) => a.id === l.id) ? { ...l, items: l.items.filter((i) => !i.done) } : l)));
  };

  const totalDone = activeLists.reduce((n, l) => n + l.items.filter((i) => i.done).length, 0);

  return (
    <AppRoot>
      <LargeTitle title="Reminders" subtitle={`${openCount} open ${openCount === 1 ? 'reminder' : 'reminders'}`} />
      <div className="rem-chips" role="tablist" aria-label="Lists">
        <button type="button" role="tab" aria-selected={selected === 'all'} className={cx('rem-chip', selected === 'all' && 'active')} onClick={() => setSelected('all')}>
          <span className="rem-chip-dot" style={{ background: '#8e8e93' }} />
          All
          <em>{lists.reduce((n, l) => n + l.items.filter((i) => !i.done).length, 0)}</em>
        </button>
        {lists.map((l) => (
          <button key={l.id} type="button" role="tab" aria-selected={selected === l.id} className={cx('rem-chip', selected === l.id && 'active')} onClick={() => setSelected(l.id)}>
            <span className="rem-chip-dot" style={{ background: l.color }} />
            {l.name}
            <em>{l.items.filter((i) => !i.done).length}</em>
          </button>
        ))}
      </div>

      <div className="app-scroll rem-scroll">
        {activeLists.length === 0 && <EmptyState icon="list" title="No Reminders" text="Add your first reminder below." />}
        {activeLists.map((l) => {
          const open = l.items.filter((i) => !i.done);
          const done = l.items.filter((i) => i.done);
          return (
            <div key={l.id} className="rem-list">
              <div className="rem-list-head">
                <span className="rem-list-dot" style={{ background: l.color }} />
                <span className="rem-list-name">{l.name}</span>
                <span className="rem-list-count">{open.length}</span>
              </div>
              {l.items.length === 0 && <div className="rem-empty">No reminders in this list — add one below.</div>}
              {open.map((item) => (
                <div key={item.id} className="rem-item">
                  <button type="button" className="rem-check" aria-label={`Complete ${item.text}`} aria-pressed={false} onClick={() => toggleItem(l.id, item.id)} style={{ borderColor: l.color }} />
                  <span className="rem-text">{item.text}</span>
                  <button type="button" className="rem-del" aria-label={`Delete ${item.text}`} onClick={() => removeItem(l.id, item.id)}>
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              ))}
              {done.length > 0 && (
                <>
                  <button type="button" className="rem-done-head" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
                    <Icon name={showDone ? 'down' : 'right'} size={13} strokeWidth={2.4} />
                    Completed · {done.length}
                  </button>
                  {showDone &&
                    done.map((item) => (
                      <div key={item.id} className="rem-item done">
                        <button type="button" className="rem-check checked" aria-label={`Mark ${item.text} incomplete`} onClick={() => toggleItem(l.id, item.id)}>
                          <Icon name="check" size={13} strokeWidth={2.8} />
                        </button>
                        <span className="rem-text">{item.text}</span>
                        <button type="button" className="rem-del" aria-label={`Delete ${item.text}`} onClick={() => removeItem(l.id, item.id)}>
                          <Icon name="trash" size={15} />
                        </button>
                      </div>
                    ))}
                </>
              )}
            </div>
          );
        })}
        {totalDone > 0 && (
          <button type="button" className="pill-btn pill-gray rem-clear" onClick={clearDone}>
            Clear Completed ({totalDone})
          </button>
        )}
      </div>

      <div className="rem-addbar">
        <input
          className="rem-add-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addReminder();
          }}
          placeholder={targetListId ? `New reminder in ${selected === 'all' ? lists[0]?.name || 'Reminders' : activeLists[0]?.name || 'list'}` : 'New reminder'}
          aria-label="New reminder"
          enterKeyHint="done"
        />
        <button type="button" className="rem-add-btn" onClick={addReminder} disabled={!draft.trim()} aria-label="Add reminder">
          <Icon name="plus" size={18} strokeWidth={2.5} />
        </button>
      </div>
    </AppRoot>
  );
}
