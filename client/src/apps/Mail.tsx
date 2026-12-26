import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../render';
import { cx, formatClock, isEmail, pad2, uid } from '../lib/util';
import { useOS } from '../os/store';
import { AppRoot, Confirm, EmptyState, Group, IconButton, LargeTitle, NavBar, PillButton, Row, ScreenModal, Scroll, useAppData } from './shared';
import { consumeMail } from './handoff';

const APP_ID = 'com.nyx.mail';
const OWNER = 'owner@nyx.local';

type Folder = 'inbox' | 'sent' | 'trash';

interface MailItem {
  id: string;
  folder: Folder;
  from: string;
  to: string;
  subject: string;
  body: string;
  time: number;
  read: boolean;
}

interface ComposeState {
  to: string;
  subject: string;
  body: string;
  error?: string | null;
}

const FOLDERS: Array<{ id: Folder; label: string; icon: string; tint: string }> = [
  { id: 'inbox', label: 'Inbox', icon: 'mail', tint: '#0a84ff' },
  { id: 'sent', label: 'Sent', icon: 'send', tint: '#30d158' },
  { id: 'trash', label: 'Trash', icon: 'trash', tint: '#8e8e93' },
];

function mailDate(ts: number, is24: boolean): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return formatClock(d, is24);
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fullDate(ts: number, is24: boolean): string {
  const d = new Date(ts);
  const day = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const time = is24 ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : formatClock(d, false) + (d.getHours() < 12 ? ' AM' : ' PM');
  return `${day} at ${time}`;
}

function preview(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > 96 ? `${flat.slice(0, 96)}…` : flat || '(No content)';
}

export default function Mail() {
  const [mail, setMail] = useAppData<MailItem[]>(APP_ID, 'mail.json', []);
  const is24 = useOS((s) => s.settings.timeFormat === '24');
  const [folder, setFolder] = useState<Folder | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [compose, setCompose] = useState<ComposeState | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [handledHandoff, setHandledHandoff] = useState(false);

  // Handoff from Contacts → "mail".
  useEffect(() => {
    if (handledHandoff) return;
    setHandledHandoff(true);
    const req = consumeMail();
    if (req) setCompose({ to: req.to, subject: '', body: '' });
  }, [handledHandoff]);

  const sorted = useMemo(() => [...mail].sort((a, b) => b.time - a.time), [mail]);

  const counts = useMemo(() => {
    const inbox = mail.filter((m) => m.folder === 'inbox');
    return {
      inbox: inbox.length,
      unread: inbox.filter((m) => !m.read).length,
      sent: mail.filter((m) => m.folder === 'sent').length,
      trash: mail.filter((m) => m.folder === 'trash').length,
    };
  }, [mail]);

  const openMessage = (m: MailItem) => {
    setOpenId(m.id);
    if (m.folder === 'inbox' && !m.read) {
      setMail((prev) => prev.map((x) => (x.id === m.id ? { ...x, read: true } : x)));
    }
  };

  const openCompose = (initial?: Partial<ComposeState>) => {
    setCompose({ to: initial?.to || '', subject: initial?.subject || '', body: initial?.body || '', error: null });
  };

  const sendCompose = (e: FormEvent) => {
    e.preventDefault();
    if (!compose) return;
    const to = compose.to.trim();
    if (!to) {
      setCompose((c) => (c ? { ...c, error: 'Add at least one recipient.' } : c));
      return;
    }
    if (!isEmail(to)) {
      setCompose((c) => (c ? { ...c, error: 'That email address does not look valid.' } : c));
      return;
    }
    const item: MailItem = {
      id: uid('m_'),
      folder: 'sent',
      from: OWNER,
      to,
      subject: compose.subject.trim().slice(0, 140) || '(No Subject)',
      body: compose.body.trim(),
      time: Date.now(),
      read: true,
    };
    setMail((prev) => [item, ...prev]);
    setCompose(null);
    setFolder('sent');
    setOpenId(null);
    useOS.getState().pushToast('Message sent · saved to Sent', 'success');
  };

  const moveToTrash = (m: MailItem) => {
    setMail((prev) => prev.map((x) => (x.id === m.id ? { ...x, folder: 'trash' as const } : x)));
    setOpenId(null);
    useOS.getState().pushToast('Moved to Trash', 'info');
  };

  const restoreFromTrash = (m: MailItem) => {
    setMail((prev) => prev.map((x) => (x.id === m.id ? { ...x, folder: 'inbox' as const, read: true } : x)));
    useOS.getState().pushToast('Restored to Inbox', 'success');
  };

  const deleteForever = (id: string) => {
    setMail((prev) => prev.filter((x) => x.id !== id));
    setOpenId(null);
    setConfirmId(null);
    useOS.getState().pushToast('Message deleted', 'info');
  };

  const openMsg = openId ? mail.find((m) => m.id === openId) || null : null;

  const composeSheet = compose ? (
    <ScreenModal open onClose={() => setCompose(null)} title="New Message" full>
      <form className="mail-compose" onSubmit={sendCompose}>
        <div className="mail-compose-row">
          <span className="mail-compose-label">To:</span>
          <input
            className="mail-compose-input"
            value={compose.to}
            onChange={(e) => setCompose((c) => (c ? { ...c, to: e.target.value, error: null } : c))}
            placeholder="name@example.com"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            aria-label="Recipient"
          />
        </div>
        <div className="mail-compose-row">
          <span className="mail-compose-label">Cc/Bcc:</span>
          <span className="mail-compose-disabled">Not available in local mail</span>
        </div>
        <div className="mail-compose-row">
          <span className="mail-compose-label">Subject:</span>
          <input
            className="mail-compose-input"
            value={compose.subject}
            onChange={(e) => setCompose((c) => (c ? { ...c, subject: e.target.value } : c))}
            placeholder="Subject"
            maxLength={140}
            aria-label="Subject"
          />
        </div>
        <textarea
          className="mail-compose-body"
          value={compose.body}
          onChange={(e) => setCompose((c) => (c ? { ...c, body: e.target.value } : c))}
          placeholder="Write your message…"
          aria-label="Message body"
          rows={10}
        />
        {compose.error && (
          <div className="form-error" role="alert">
            {compose.error}
          </div>
        )}
        <div className="mail-compose-actions">
          <div className="mail-compose-note">Mail is local to this virtual iPhone — messages are saved to Sent and synced, but never delivered to real email addresses.</div>
          <PillButton type="submit" disabled={!compose.to.trim()}>
            <Icon name="send" size={15} /> Send
          </PillButton>
        </div>
      </form>
    </ScreenModal>
  ) : null;

  // ---- Message detail ----
  if (openMsg) {
    const fromLabel = openMsg.folder === 'sent' ? 'Me' : openMsg.from;
    const replyTo = openMsg.folder === 'sent' ? openMsg.to : openMsg.from;
    return (
      <AppRoot>
        <NavBar
          onBack={() => setOpenId(null)}
          title={folder === 'trash' ? 'Trash' : openMsg.folder === 'sent' ? 'Sent' : 'Inbox'}
          right={
            <>
              {openMsg.folder === 'trash' ? (
                <button type="button" className="text-btn" onClick={() => restoreFromTrash(openMsg)}>
                  Restore
                </button>
              ) : (
                <IconButton name="trash" label="Move to Trash" tone="danger" onClick={() => moveToTrash(openMsg)} />
              )}
            </>
          }
        />
        <Scroll className="mail-view-scroll">
          <div className="mail-view-head">
            <div className="mail-view-subject">{openMsg.subject}</div>
            <div className="mail-view-meta">
              <span className="avatar mail-avatar">{fromLabel.slice(0, 1).toUpperCase()}</span>
              <div className="mail-view-people">
                <div className="mail-view-from">
                  {fromLabel} <span className="mail-view-addr">&lt;{openMsg.from}&gt;</span>
                </div>
                <div className="mail-view-to">
                  to {openMsg.folder === 'sent' ? openMsg.to : 'me'} · {fullDate(openMsg.time, is24)}
                </div>
              </div>
            </div>
          </div>
          <div className="mail-view-body">{openMsg.body || '(No content)'}</div>
          {openMsg.folder === 'trash' && (
            <div className="mail-trash-actions">
              <PillButton tone="gray" onClick={() => restoreFromTrash(openMsg)}>
                Restore to Inbox
              </PillButton>
              <PillButton tone="danger" onClick={() => setConfirmId(openMsg.id)}>
                Delete Forever
              </PillButton>
            </div>
          )}
          {openMsg.folder !== 'trash' && (
            <div className="mail-reply-row">
              <PillButton
                tone="gray"
                onClick={() =>
                  openCompose({
                    to: replyTo,
                    subject: /^re:/i.test(openMsg.subject) ? openMsg.subject : `Re: ${openMsg.subject}`,
                    body: `\n\nOn ${fullDate(openMsg.time, is24)}, ${fromLabel} wrote:\n> ${openMsg.body.split('\n').join('\n> ')}`,
                  })
                }
              >
                <Icon name="reply" size={15} /> Reply
              </PillButton>
            </div>
          )}
        </Scroll>
        {composeSheet}
        <Confirm
          open={!!confirmId}
          title="Delete this message permanently?"
          message="It will be removed from Trash on all synced devices. This cannot be undone."
          confirmLabel="Delete Forever"
          destructive
          onCancel={() => setConfirmId(null)}
          onConfirm={() => confirmId && deleteForever(confirmId)}
        />
      </AppRoot>
    );
  }

  // ---- Folder list ----
  if (folder) {
    const label = FOLDERS.find((f) => f.id === folder)?.label || 'Mail';
    const items = sorted.filter((m) => m.folder === folder);
    return (
      <AppRoot>
        <NavBar
          onBack={() => setFolder(null)}
          title={label}
          subtitle={`${items.length} ${items.length === 1 ? 'message' : 'messages'}`}
          right={<IconButton name="edit" label="New message" tone="accent" onClick={() => openCompose()} />}
        />
        <Scroll className="mail-list-scroll">
          {items.length === 0 && (
            <EmptyState
              icon={folder === 'sent' ? 'send' : folder === 'trash' ? 'trash' : 'mail'}
              title={folder === 'sent' ? 'No Sent Messages' : folder === 'trash' ? 'Trash is Empty' : 'Inbox Zero'}
              text={
                folder === 'sent'
                  ? 'Tap compose to write a message. Sent mail is saved here.'
                  : folder === 'trash'
                    ? 'Messages you delete will appear here until you remove them permanently.'
                    : 'You have no messages in your inbox.'
              }
            />
          )}
          {items.map((m) => {
            const title = m.folder === 'sent' ? `To: ${m.to}` : m.from;
            const unread = m.folder === 'inbox' && !m.read;
            return (
              <button key={m.id} type="button" className={cx('mail-row', unread && 'unread')} onClick={() => openMessage(m)}>
                <span className={cx('mail-dot', unread && 'show')} aria-hidden="true" />
                <span className="mail-row-body">
                  <span className="mail-row-top">
                    <span className="mail-row-from">{title}</span>
                    <span className="mail-row-date">
                      {mailDate(m.time, is24)} <Icon name="right" size={12} strokeWidth={2.5} />
                    </span>
                  </span>
                  <span className="mail-row-subject">{m.subject}</span>
                  <span className="mail-row-preview">{preview(m.body)}</span>
                </span>
              </button>
            );
          })}
        </Scroll>
        {composeSheet}
      </AppRoot>
    );
  }

  // ---- Mailboxes root ----
  return (
    <AppRoot>
      <LargeTitle
        title="Mail"
        subtitle={counts.unread > 0 ? `${counts.unread} unread ${counts.unread === 1 ? 'message' : 'messages'}` : 'All caught up'}
        right={<IconButton name="edit" label="New message" tone="accent" onClick={() => openCompose()} />}
      />
      <Scroll>
        <div className="mail-folders">
          {FOLDERS.map((f) => {
            const count = counts[f.id];
            const badge = f.id === 'inbox' ? counts.unread : count;
            return (
              <button
                key={f.id}
                type="button"
                className="mail-folder"
                onClick={() => {
                  setFolder(f.id);
                  setOpenId(null);
                }}
              >
                <span className="mail-folder-icon" style={{ background: f.tint }}>
                  <Icon name={f.icon} size={18} strokeWidth={1.9} />
                </span>
                <span className="mail-folder-body">
                  <span className="mail-folder-name">{f.label}</span>
                  <span className="mail-folder-sub">
                    {f.id === 'inbox'
                      ? `${count} ${count === 1 ? 'message' : 'messages'}${counts.unread ? ` · ${counts.unread} unread` : ''}`
                      : `${count} ${count === 1 ? 'message' : 'messages'}`}
                  </span>
                </span>
                {badge > 0 && <span className="mail-count">{badge}</span>}
                <Icon name="right" size={15} className="row-chevron" strokeWidth={2.3} />
              </button>
            );
          })}
        </div>

        <Group header="Account" footer="Mail is stored in this app's sandbox container (/var/mobile/Containers/Data/Application/com.nyx.mail) and synced with your device state. Sending only saves a copy to Sent — nothing leaves this virtual iPhone.">
          <Row icon="mail" iconBg="#0a84ff" label={OWNER} sub="Local mailbox · this device only" />
        </Group>
      </Scroll>
      {composeSheet}
    </AppRoot>
  );
}
