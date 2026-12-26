import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../render';
import { cx, formatClock, uid } from '../lib/util';
import { playTone } from '../os/AudioBus';
import { useOS } from '../os/store';
import { AppRoot, EmptyState, IconButton, LargeTitle, NavBar, ScreenModal, Scroll, SearchField, useAppData } from './shared';
import { consumeMessage } from './handoff';
import { contactName, formatPhone, initialsOf, type Contact } from './Phone';

const APP_ID = 'com.nyx.messages';
const CONTACTS_APP = 'com.nyx.contacts';

interface Msg {
  id: string;
  from: 'me' | 'them';
  text: string;
  time: number;
}

interface Thread {
  id: string;
  name: string;
  phone: string;
  messages: Msg[];
}

interface ActiveChat {
  threadId: string | null;
  name: string;
  phone: string;
}

function volume() {
  const s = useOS.getState();
  return s.settings.silent ? 0 : s.settings.volume;
}

function replyFor(text: string, turn: number): string {
  const t = text.toLowerCase();
  if (/\b(hi|hello|hey|yo|sup)\b/.test(t)) return 'Hey! Good to hear from you.';
  if (t.includes('?')) {
    const answers = ['Good question — let me check and get back to you.', 'I think so, yes.', 'Not sure yet, I will confirm shortly.', 'Honestly, no idea. You tell me!'];
    return answers[turn % answers.length];
  }
  if (/lunch|dinner|breakfast|coffee|food/.test(t)) return 'I am in. What time works?';
  if (/build|ship|deploy|live|sync|snapshot/.test(t)) return 'Nice — send it over when it is ready.';
  if (/call|phone|ring/.test(t)) return 'Call me anytime, I am around.';
  if (/thank/.test(t)) return 'Anytime.';
  if (/link/.test(t)) return 'Got it, opening it now.';
  if (/love|great|awesome|nice|cool/.test(t)) return 'Right? I thought so too.';
  const fallback = ['Sounds good.', 'Got it.', 'Okay, talk soon.', 'Makes sense to me.', 'Let me know how it goes.'];
  return fallback[turn % fallback.length];
}

const AVATAR_GRADIENTS = [
  ['#ff8a5b', '#e0457b'],
  ['#5b8cff', '#5e5ce6'],
  ['#34c759', '#0f9d58'],
  ['#ffb340', '#ff7a00'],
  ['#bf5af2', '#6e5bff'],
  ['#64d2ff', '#0a84ff'],
];

function avatarGradient(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const [a, b] = AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
  return `linear-gradient(160deg, ${a}, ${b})`;
}

function threadStamp(ts: number, use24: boolean): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return formatClock(d, use24);
  const diff = Math.round((now.getTime() - ts) / 86_400_000);
  if (diff < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' });
}

export default function Messages() {
  const [threads, setThreads] = useAppData<Thread[]>(APP_ID, 'threads.json', []);
  const [contacts] = useAppData<Contact[]>(CONTACTS_APP, 'contacts.json', []);
  const [active, setActive] = useState<ActiveChat | null>(null);
  const [composing, setComposing] = useState(false);
  const [query, setQuery] = useState('');
  const is24 = useOS((s) => s.settings.timeFormat === '24');
  const replyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef<ActiveChat | null>(null);
  activeRef.current = active;

  useEffect(
    () => () => {
      if (replyTimer.current) clearTimeout(replyTimer.current);
    },
    [],
  );

  const openChat = (name: string, phone: string) => {
    const existing = threads.find((t) => t.phone.replace(/\D/g, '') === phone.replace(/\D/g, ''));
    if (existing) setActive({ threadId: existing.id, name: existing.name, phone: existing.phone });
    else setActive({ threadId: null, name, phone });
  };

  // Handoff from Contacts → "message".
  useEffect(() => {
    const req = consumeMessage();
    if (!req) return;
    const c = contacts.find((x) => x.phone === req.to || (req.name && contactName(x) === req.name));
    openChat(c ? contactName(c) : req.name || formatPhone(req.to), req.to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sortedThreads = useMemo(() => {
    const list = [...threads].map((t) => ({
      thread: t,
      last: t.messages[t.messages.length - 1],
      stamp: t.messages.length ? t.messages[t.messages.length - 1].time : 0,
    }));
    list.sort((a, b) => b.stamp - a.stamp);
    return list;
  }, [threads]);

  const q = query.trim().toLowerCase();
  const visibleThreads = q
    ? sortedThreads.filter(({ thread }) => `${thread.name} ${thread.phone} ${thread.messages.map((m) => m.text).join(' ')}`.toLowerCase().includes(q))
    : sortedThreads;

  const sendMessage = (text: string) => {
    const chat = activeRef.current;
    const body = text.trim();
    if (!chat || !body) return;
    const now = Date.now();
    const msg: Msg = { id: uid('m_'), from: 'me', text: body, time: now };
    const existing = chat.threadId ? threads.find((t) => t.id === chat.threadId) : undefined;
    const targetId = existing ? existing.id : uid('t_');
    const turn = existing ? existing.messages.filter((m) => m.from === 'me').length + 1 : 1;

    if (existing) {
      setThreads((prev) => prev.map((t) => (t.id === existing.id ? { ...t, messages: [...t.messages, msg] } : t)));
    } else {
      setThreads((prev) => [...prev, { id: targetId, name: chat.name, phone: chat.phone, messages: [msg] } as Thread]);
      setActive({ threadId: targetId, name: chat.name, phone: chat.phone });
    }
    playTone('send', volume());

    const replyText = replyFor(body, turn);
    if (replyTimer.current) clearTimeout(replyTimer.current);
    replyTimer.current = setTimeout(() => {
      const reply: Msg = { id: uid('m_'), from: 'them', text: replyText, time: Date.now() };
      setThreads((prev) => prev.map((t) => (t.id === targetId ? { ...t, messages: [...t.messages, reply] } : t)));
      playTone('receive', volume());
    }, 1400 + Math.min(1200, body.length * 18));
  };

  if (active) {
    const thread = active.threadId ? threads.find((t) => t.id === active.threadId) : undefined;
    return (
      <AppRoot>
        <ChatView
          name={thread?.name || active.name}
          phone={thread?.phone || active.phone}
          messages={thread?.messages || []}
          is24={is24}
          onBack={() => setActive(null)}
          onSend={sendMessage}
        />
      </AppRoot>
    );
  }

  return (
    <AppRoot>
      <LargeTitle title="Messages" subtitle={`${threads.length} ${threads.length === 1 ? 'conversation' : 'conversations'}`} right={<IconButton name="edit" label="New message" tone="accent" onClick={() => setComposing(true)} />} />
      <SearchField value={query} onChange={setQuery} placeholder="Search messages" />
      <div style={{ height: 10 }} />
      <Scroll>
        {threads.length === 0 && <EmptyState icon="edit" title="No Conversations" text="Tap the compose button to start a conversation with one of your contacts." />}
        {threads.length > 0 && visibleThreads.length === 0 && <EmptyState icon="search" title="No Results" text={`No messages match “${query.trim()}”.`} />}
        {visibleThreads.map(({ thread, last }) => {
          const stamp = threadStamp(last?.time || 0, is24);
          const unread = last && last.from === 'them' ? 1 : 0;
          return (
            <button key={thread.id} type="button" className="msg-thread-row" onClick={() => openChat(thread.name, thread.phone)}>
              <span className="avatar msg-avatar" style={{ background: avatarGradient(thread.name) }}>
                {initialsOf(thread.name)}
              </span>
              <span className="msg-thread-body">
                <span className="msg-thread-top">
                  <span className="msg-thread-name">{thread.name}</span>
                  <span className="msg-thread-time">
                    {stamp} {unread ? '›' : ''}
                  </span>
                </span>
                <span className="msg-thread-preview">
                  {last ? `${last.from === 'me' ? 'You: ' : ''}${last.text}` : 'No messages yet'}
                </span>
              </span>
            </button>
          );
        })}
      </Scroll>

      <ScreenModal open={composing} onClose={() => setComposing(false)} title="New Message" full>
        <div style={{ padding: '0 0 8px' }}>
          <div className="group-header" style={{ paddingTop: 4 }}>
            To: Contacts
          </div>
        </div>
        {contacts.length === 0 && <EmptyState icon="user" title="No Contacts" text="Add contacts in the Contacts app to start a new conversation." />}
        {contacts.map((c) => (
          <button
            key={c.id}
            type="button"
            className="simple-row"
            onClick={() => {
              setComposing(false);
              openChat(contactName(c), c.phone);
            }}
          >
            <span className="avatar msg-avatar msg-avatar-sm" style={{ background: avatarGradient(contactName(c)) }}>
              {initialsOf(contactName(c))}
            </span>
            <span className="simple-row-body">
              <span className="simple-row-title">{contactName(c)}</span>
              <span className="simple-row-sub">{formatPhone(c.phone)}</span>
            </span>
            <Icon name="right" size={15} className="row-chevron" strokeWidth={2.4} />
          </button>
        ))}
      </ScreenModal>
    </AppRoot>
  );
}

function ChatView({
  name,
  phone,
  messages,
  is24,
  onBack,
  onSend,
}: {
  name: string;
  phone: string;
  messages: Msg[];
  is24: boolean;
  onBack: () => void;
  onSend: (text: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const lastCount = messages.length;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastCount]);

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
  };

  return (
    <>
      <NavBar
        onBack={onBack}
        title={name}
        right={
          <span className="avatar msg-avatar msg-avatar-sm" style={{ background: avatarGradient(name) }}>
            {initialsOf(name)}
          </span>
        }
      />
      <div className="msg-list" ref={listRef} data-testid="message-list">
        {messages.length === 0 && (
          <div className="msg-start">
            <span className="avatar msg-avatar" style={{ background: avatarGradient(name) }}>
              {initialsOf(name)}
            </span>
            <div className="msg-start-name">{name}</div>
            <div className="msg-start-phone">{formatPhone(phone)}</div>
            <div className="msg-start-hint">iMessage-style simulation · replies are generated locally</div>
          </div>
        )}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const showTime = !prev || m.time - prev.time > 15 * 60_000;
          return (
            <div key={m.id}>
              {showTime && <div className="msg-time-sep">{new Date(m.time).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</div>}
              <div className={cx('msg-row', m.from === 'me' ? 'me' : 'them')}>
                <div className="msg-bubble">
                  {m.text}
                  <span className="msg-bubble-time">{formatClock(new Date(m.time), is24)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="msg-composer">
        <input
          className="msg-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Message"
          aria-label="Message"
          maxLength={2000}
          autoFocus
        />
        <button type="button" className="msg-send" onClick={submit} disabled={!draft.trim()} aria-label="Send message">
          <Icon name="up" size={18} strokeWidth={2.6} />
        </button>
      </div>
    </>
  );
}
