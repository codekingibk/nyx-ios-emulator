import { useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../render';
import { cx, isEmail, uid } from '../lib/util';
import { openApp } from '../os/os';
import { useOS } from '../os/store';
import { AppRoot, Confirm, EmptyState, Group, IconButton, LargeTitle, NavBar, PillButton, Row, ScreenModal, Scroll, SearchField, Toggle, useAppData } from './shared';
import { requestDial, requestMail, requestMessage } from './handoff';
import { contactName, formatPhone, initialsOf, type Contact } from './Phone';

const CONTACTS_APP = 'com.nyx.contacts';

interface Draft {
  id: string | null;
  first: string;
  last: string;
  phone: string;
  email: string;
  org: string;
  favorite: boolean;
}

const AVATAR_GRADIENTS = [
  ['#ff8a5b', '#e0457b'],
  ['#5b8cff', '#5e5ce6'],
  ['#34c759', '#0f9d58'],
  ['#ffb340', '#ff7a00'],
  ['#bf5af2', '#6e5bff'],
  ['#64d2ff', '#0a84ff'],
  ['#ff6b81', '#c0392b'],
];

function avatarBackground(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const [a, b] = AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
  return `linear-gradient(160deg, ${a}, ${b})`;
}

function startNewDraft(): Draft {
  return { id: null, first: '', last: '', phone: '', email: '', org: '', favorite: false };
}

export default function Contacts() {
  const [contacts, setContacts] = useAppData<Contact[]>(CONTACTS_APP, 'contacts.json', []);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const selected = openId ? contacts.find((c) => c.id === openId) || null : null;
  const q = query.trim().toLowerCase();

  const sections = useMemo(() => {
    const visible = contacts
      .filter((c) => !q || `${contactName(c)} ${c.org} ${c.phone} ${c.email}`.toLowerCase().includes(q))
      .sort((a, b) => contactName(a).localeCompare(contactName(b), undefined, { sensitivity: 'base' }));
    const map = new Map<string, Contact[]>();
    for (const c of visible) {
      const letter = (c.first.trim() || c.last.trim() || '#').slice(0, 1).toUpperCase();
      const key = /[A-Z]/.test(letter) ? letter : '#';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(c);
    }
    return [...map.entries()].map(([letter, items]) => ({ letter, items }));
  }, [contacts, q]);

  const startEdit = (c: Contact) => {
    setFormError(null);
    setEditing({ id: c.id, first: c.first, last: c.last, phone: c.phone, email: c.email, org: c.org, favorite: c.favorite });
  };

  const startNew = () => {
    setFormError(null);
    setEditing(startNewDraft());
  };

  const patchDraft = (patch: Partial<Draft>) => setEditing((d) => (d ? { ...d, ...patch } : d));

  const saveDraft = (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const first = editing.first.trim().slice(0, 60);
    const last = editing.last.trim().slice(0, 60);
    const phone = editing.phone.trim().slice(0, 32);
    const email = editing.email.trim().slice(0, 120);
    const org = editing.org.trim().slice(0, 80);
    if (!first && !last) return setFormError('Enter a first or last name.');
    if (!phone) return setFormError('Enter a phone number.');
    if (phone.replace(/\D/g, '').length < 5) return setFormError('That phone number looks too short.');
    if (email && !isEmail(email)) return setFormError('That email address does not look valid.');

    const next: Contact = {
      id: editing.id || uid('c_'),
      first,
      last,
      phone,
      email,
      org,
      favorite: editing.favorite,
    };
    setContacts((prev) => (editing.id ? prev.map((c) => (c.id === editing.id ? next : c)) : [...prev, next]));
    setEditing(null);
    setFormError(null);
    useOS.getState().pushToast(editing.id ? 'Contact updated' : 'Contact added', 'success');
    if (!editing.id) {
      setQuery('');
      setOpenId(next.id);
    }
  };

  const call = (c: Contact) => {
    if (!c.phone.trim()) return;
    requestDial({ name: contactName(c), phone: c.phone });
    openApp('phone');
  };

  const message = (c: Contact) => {
    if (!c.phone.trim()) return;
    requestMessage({ to: c.phone, name: contactName(c) });
    openApp('messages');
  };

  const mail = (c: Contact) => {
    if (!c.email.trim()) {
      useOS.getState().pushToast('This contact has no email address', 'info');
      return;
    }
    requestMail({ to: c.email, name: contactName(c) });
    openApp('mail');
  };

  const toggleFavorite = (c: Contact) => {
    setContacts((prev) => prev.map((x) => (x.id === c.id ? { ...x, favorite: !x.favorite } : x)));
  };

  const removeContact = (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
    setConfirmDelete(null);
    setOpenId(null);
    useOS.getState().pushToast('Contact deleted', 'info');
  };

  const editSheet = editing ? (
    <ScreenModal open onClose={() => setEditing(null)} title={editing.id ? 'Edit Contact' : 'New Contact'} full>
      <form onSubmit={saveDraft} className="contact-form">
        <div className="form-row-2">
          <div className="form-field">
            <label className="form-label" htmlFor="ct-first">
              First name
            </label>
            <input
              id="ct-first"
              className="form-input"
              value={editing.first}
              onChange={(e) => patchDraft({ first: e.target.value })}
              placeholder="First"
              maxLength={60}
              autoComplete="off"
              autoFocus
            />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="ct-last">
              Last name
            </label>
            <input
              id="ct-last"
              className="form-input"
              value={editing.last}
              onChange={(e) => patchDraft({ last: e.target.value })}
              placeholder="Last"
              maxLength={60}
              autoComplete="off"
            />
          </div>
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="ct-phone">
            Phone
          </label>
          <input
            id="ct-phone"
            className="form-input"
            value={editing.phone}
            onChange={(e) => patchDraft({ phone: e.target.value })}
            placeholder="+1 415 555 0133"
            inputMode="tel"
            maxLength={32}
            autoComplete="off"
          />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="ct-email">
            Email
          </label>
          <input
            id="ct-email"
            className="form-input"
            value={editing.email}
            onChange={(e) => patchDraft({ email: e.target.value })}
            placeholder="Optional"
            inputMode="email"
            maxLength={120}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="ct-org">
            Company / Notes
          </label>
          <input
            id="ct-org"
            className="form-input"
            value={editing.org}
            onChange={(e) => patchDraft({ org: e.target.value })}
            placeholder="Optional"
            maxLength={80}
            autoComplete="off"
          />
        </div>
        <div className="form-field">
          <div className="contact-fav-row">
            <span>
              <strong>Favorite</strong>
              <em>Show at the top of Phone → Favorites</em>
            </span>
            <Toggle checked={editing.favorite} onChange={(v) => patchDraft({ favorite: v })} label="Favorite" />
          </div>
        </div>
        {formError && (
          <div className="form-error" role="alert">
            {formError}
          </div>
        )}
        <div className="form-actions">
          <PillButton tone="gray" onClick={() => setEditing(null)}>
            Cancel
          </PillButton>
          <PillButton type="submit">Save</PillButton>
        </div>
      </form>
    </ScreenModal>
  ) : null;

  // ---- Contact detail ----
  if (selected) {
    const name = contactName(selected) || 'No Name';
    return (
      <AppRoot>
        <NavBar
          onBack={() => setOpenId(null)}
          title=""
          right={
            <button type="button" className="text-btn" onClick={() => startEdit(selected)}>
              Edit
            </button>
          }
        />
        <Scroll className="contact-detail-scroll">
          <div className="contact-hero">
            <span className="avatar contact-avatar" style={{ background: avatarBackground(name) }}>
              {initialsOf(name)}
            </span>
            <div className="contact-name">{name}</div>
            {selected.org && <div className="contact-org">{selected.org}</div>}
            {selected.favorite && (
              <div className="contact-fav-tag">
                <Icon name="star" size={12} /> Favorite
              </div>
            )}
          </div>

          <div className="contact-actions">
            <button type="button" onClick={() => message(selected)} disabled={!selected.phone}>
              <span className="contact-action-icon">
                <Icon name="edit" size={19} />
              </span>
              <span>message</span>
            </button>
            <button type="button" onClick={() => call(selected)} disabled={!selected.phone}>
              <span className="contact-action-icon">
                <Icon name="phone" size={19} />
              </span>
              <span>call</span>
            </button>
            <button type="button" onClick={() => mail(selected)} disabled={!selected.email}>
              <span className="contact-action-icon">
                <Icon name="mail" size={19} />
              </span>
              <span>mail</span>
            </button>
            <button type="button" onClick={() => toggleFavorite(selected)} aria-pressed={selected.favorite}>
              <span className={cx('contact-action-icon', selected.favorite && 'active')}>
                <Icon name="star" size={19} />
              </span>
              <span>{selected.favorite ? 'favorited' : 'favorite'}</span>
            </button>
          </div>

          <Group>
            {selected.phone && (
              <Row icon="phone" iconBg="#34c759" label={formatPhone(selected.phone)} sub="mobile" onClick={() => call(selected)} chevron />
            )}
            {selected.email && (
              <Row icon="mail" iconBg="#0a84ff" label={selected.email} sub="email" onClick={() => mail(selected)} chevron />
            )}
            {selected.org && <Row icon="user" iconBg="#8e8e93" label={selected.org} sub="company / notes" />}
          </Group>

          <Group>
            <Row icon="trash" iconBg="#ff3b30" label="Delete Contact" danger onClick={() => setConfirmDelete(selected.id)} />
          </Group>
        </Scroll>

        <Confirm
          open={confirmDelete === selected.id}
          title={`Delete ${name}?`}
          message="This contact will be removed from Contacts and Phone favorites on all synced devices."
          confirmLabel="Delete Contact"
          destructive
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => removeContact(selected.id)}
        />
        {editSheet}
      </AppRoot>
    );
  }

  // ---- All contacts ----
  return (
    <AppRoot>
      <LargeTitle
        title="Contacts"
        subtitle={`${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'}`}
        right={<IconButton name="plus" label="Add contact" tone="accent" onClick={startNew} />}
      />
      <SearchField value={query} onChange={setQuery} placeholder="Search contacts" />
      <div style={{ height: 10 }} />
      <Scroll className="contacts-scroll">
        {contacts.length === 0 && (
          <EmptyState icon="user" title="No Contacts" text="Tap + to add your first contact. Contacts can be called, messaged and emailed from their card." />
        )}
        {contacts.length > 0 && sections.length === 0 && <EmptyState icon="search" title="No Results" text={`No contacts match “${query.trim()}”.`} />}
        {sections.map((sec) => (
          <div key={sec.letter} className="contacts-section">
            <div className="contacts-letter">{sec.letter}</div>
            <div className="contacts-card">
              {sec.items.map((c) => {
                const name = contactName(c);
                return (
                  <button key={c.id} type="button" className="contact-row" onClick={() => setOpenId(c.id)}>
                    <span className="avatar contact-avatar-sm" style={{ background: avatarBackground(name) }}>
                      {initialsOf(name)}
                    </span>
                    <span className="contact-row-body">
                      <span className="contact-row-name">
                        {name}
                        {c.favorite && <Icon name="star" size={12} className="contact-row-star" />}
                      </span>
                      <span className="contact-row-sub">{c.org || formatPhone(c.phone) || c.email}</span>
                    </span>
                    <Icon name="right" size={14} className="row-chevron" strokeWidth={2.3} />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {contacts.length > 0 && (
          <div className="contact-foot">
            {contacts.length} {contacts.length === 1 ? 'contact' : 'contacts'} · shared with Phone, Messages and Mail inside NyxOS
          </div>
        )}
      </Scroll>
      {editSheet}
    </AppRoot>
  );
}
