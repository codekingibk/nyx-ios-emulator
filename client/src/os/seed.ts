import { api } from '../lib/api';
import { svgToDataUrl, uid } from '../lib/util';
import { vfs } from './VFS';

export function contactPathFile(appId: string, file: string): string {
  return `/var/mobile/Containers/Data/Application/${appId}/Documents/${file}`;
}

function artSvg(i: number): string {
  const palettes: Array<[string, string, string, string]> = [
    ['#0f2027', '#203a43', '#2c5364', '#ffb86b'],
    ['#42275a', '#734b6d', '#ff8a80', '#ffe0b2'],
    ['#0b486b', '#3b8686', '#79bd9a', '#f7f7b6'],
    ['#141e30', '#243b55', '#ff7e5f', '#feb47b'],
    ['#232526', '#414345', '#8e54e9', '#4776e6'],
    ['#1a2a6c', '#b21f1f', '#fdbb2d', '#ffffff'],
  ];
  const [a, b, c, d] = palettes[i % palettes.length];
  const sunX = 70 + ((i * 53) % 220);
  const sunY = 110 + ((i * 37) % 90);
  const hill1 = 250 + ((i * 23) % 60);
  const hill2 = 300 + ((i * 31) % 50);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 480">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>
    <radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${d}"/><stop offset="1" stop-color="${d}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="360" height="480" fill="url(#sky)"/>
  <circle cx="${sunX}" cy="${sunY}" r="95" fill="url(#sun)" opacity=".85"/>
  <circle cx="${sunX}" cy="${sunY}" r="34" fill="${d}" opacity=".95"/>
  <path d="M0 ${hill1} Q 90 ${hill1 - 70} 180 ${hill1} T 360 ${hill1 - 20} V480 H0 Z" fill="${b}" opacity=".9"/>
  <path d="M0 ${hill2} Q 120 ${hill2 - 60} 230 ${hill2 + 6} T 360 ${hill2 - 28} V480 H0 Z" fill="${a}" opacity=".92"/>
  <path d="M0 ${hill2 + 50} Q 140 ${hill2 + 6} 360 ${hill2 + 60} V480 H0 Z" fill="#05070c" opacity=".78"/>
  <text x="22" y="458" font-family="system-ui,sans-serif" font-size="13" fill="#ffffff" opacity=".65">NyxOS · Memory ${String(i + 1).padStart(2, '0')}</text>
</svg>`;
}

export function seedVfs(): void {
  const existing = vfs.readText(contactPathFile('com.nyx.files', 'Welcome.txt'));
  if (existing) return;

  vfs.mkdir('/var/mobile/Documents');
  vfs.mkdir('/var/mobile/DCIM');
  vfs.mkdir('/var/mobile/Downloads');

  vfs.writeText(
    '/var/mobile/Documents/Welcome.txt',
    [
      'Welcome to NyxOS.',
      '',
      'This virtual iPhone runs a real operating-system shell inside your browser:',
      ' • Home screen, lock screen, gestures and the app switcher are driven by a small kernel.',
      ' • Files live in a sandbox rooted at /var/mobile and sync to your private backend (12 MB quota).',
      ' • Built-in apps are part of NyxOS. Third-party apps are .nyxapp packages installed from the App Store',
      '   or sideloaded, and run sandboxed in an iframe with a narrow window.nyx bridge.',
      ' • Camera uses your real camera when you grant permission and a virtual viewfinder otherwise.',
      '',
      'Try: swipe down from the top-right for Control Centre, swipe down on the home screen for Spotlight,',
      'swipe up from the bottom edge to go home, and swipe up on the home screen for the app switcher.',
    ].join('\n'),
  );

  for (let i = 0; i < 6; i++) {
    vfs.writeText(`/var/mobile/DCIM/IMG_${String(1001 + i)}.svg`, artSvg(i), 'image/svg+xml');
  }
  vfs.writeText(
    '/var/mobile/Documents/Ideas.md',
    '# Ideas\n\n- Build a tiny OS in the browser\n- Make persistence boring and reliable\n- Ship the App Store demo package\n',
    'text/markdown',
  );

  // Contacts
  const contacts = [
    { id: 'c_adaeze', first: 'Adaeze', last: 'Okafor', phone: '+2348035550142', email: 'adaeze@example.com', org: 'Nyx Labs', favorite: true },
    { id: 'c_tunde', first: 'Tunde', last: 'Bakare', phone: '+2348065550187', email: 'tunde@example.com', org: '', favorite: true },
    { id: 'c_maya', first: 'Maya', last: 'Chen', phone: '+14155550133', email: 'maya@example.com', org: 'Studio North', favorite: false },
    { id: 'c_samuel', first: 'Samuel', last: 'Adeyemi', phone: '+2347015550166', email: 'samuel@example.com', org: '', favorite: false },
    { id: 'c_zainab', first: 'Zainab', last: 'Musa', phone: '+2348095550119', email: 'zainab@example.com', org: 'Field Notes', favorite: false },
  ];
  vfs.writeText(contactPathFile('com.nyx.contacts', 'contacts.json'), JSON.stringify(contacts), 'application/json');

  // Messages
  const now = Date.now();
  const threads = [
    {
      id: 't_adaeze',
      name: 'Adaeze Okafor',
      phone: '+2348035550142',
      messages: [
        { id: 'm1', from: 'them', text: 'Hey! Did the new build finish syncing?', time: now - 1000 * 60 * 52 },
        { id: 'm2', from: 'me', text: 'Yep, snapshot layer is in. Restore works.', time: now - 1000 * 60 * 49 },
        { id: 'm3', from: 'them', text: 'Send me the link when it is live.', time: now - 1000 * 60 * 47 },
      ],
    },
    {
      id: 't_tunde',
      name: 'Tunde Bakare',
      phone: '+2348065550187',
      messages: [
        { id: 'm1', from: 'them', text: 'Lunch tomorrow?', time: now - 1000 * 60 * 60 * 5 },
        { id: 'm2', from: 'me', text: 'Works for me. 12:30?', time: now - 1000 * 60 * 60 * 4.8 },
      ],
    },
    {
      id: 't_maya',
      name: 'Maya Chen',
      phone: '+14155550133',
      messages: [{ id: 'm1', from: 'them', text: 'The gradient palette looks great on the lock screen.', time: now - 1000 * 60 * 60 * 26 }],
    },
  ];
  vfs.writeText(contactPathFile('com.nyx.messages', 'threads.json'), JSON.stringify(threads), 'application/json');

  // Notes
  const notes = [
    { id: uid('n_'), title: 'Welcome to Notes', body: 'Everything here is stored in /var/mobile/Containers/Data/Application/com.nyx.notes and synced to your backend.', updatedAt: now - 1000 * 60 * 12, pinned: true },
    { id: uid('n_'), title: 'Groceries', body: 'Oat milk\nCoffee beans\nBlueberries\nGreek yoghurt', updatedAt: now - 1000 * 60 * 60 * 3, pinned: false },
  ];
  vfs.writeText(contactPathFile('com.nyx.notes', 'notes.json'), JSON.stringify(notes), 'application/json');

  // Reminders
  const lists = [
    {
      id: 'l_today',
      name: 'Today',
      color: '#0a84ff',
      items: [
        { id: uid('r_'), text: 'Try Control Centre', done: false },
        { id: uid('r_'), text: 'Install an app from the App Store', done: false },
        { id: uid('r_'), text: 'Take a photo', done: true },
      ],
    },
    {
      id: 'l_shopping',
      name: 'Shopping',
      color: '#ff9f0a',
      items: [{ id: uid('r_'), text: 'AA batteries', done: false }],
    },
  ];
  vfs.writeText(contactPathFile('com.nyx.reminders', 'lists.json'), JSON.stringify(lists), 'application/json');

  // Calendar
  const day = new Date();
  const mk = (offset: number, hour: number, title: string, location: string, color: string) => {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset, hour, 0, 0, 0);
    return { id: uid('e_'), title, date: d.toISOString().slice(0, 10), start: hour * 60, duration: 60, location, color, notes: '' };
  };
  const events = [
    mk(0, 10, 'Standup', 'Zoom', '#0a84ff'),
    mk(0, 15, 'Design review', 'Studio', '#5e5ce6'),
    mk(1, 12, 'Lunch with Tunde', 'Cafe', '#ff9f0a'),
    mk(3, 9, 'Ship NyxOS demo', 'Home office', '#30d158'),
  ];
  vfs.writeText(contactPathFile('com.nyx.calendar', 'events.json'), JSON.stringify(events), 'application/json');

  // Mail
  const mail = [
    { id: uid('m_'), folder: 'inbox', from: 'NyxOS Team', to: 'owner@nyx.local', subject: 'Welcome to NyxOS Mail', body: 'Hi,\n\nThis inbox lives on your virtual iPhone. Messages you compose are saved to Sent and synced like everything else.\n\n— The NyxOS Team', time: now - 1000 * 60 * 30, read: false },
    { id: uid('m_'), folder: 'inbox', from: 'App Store', to: 'owner@nyx.local', subject: 'New packages available', body: 'Sketchpad 1.2.0, Habits 1.0.0, Unit Converter 2.0.1, Focus Timer 1.1.0 and Tic-Tac-Toe 1.0.0 are ready to install from the App Store app.', time: now - 1000 * 60 * 60 * 4, read: false },
    { id: uid('m_'), folder: 'inbox', from: 'Adaeze Okafor', to: 'owner@nyx.local', subject: 'Re: snapshot layer', body: 'Restore worked on a cold start. Nice.', time: now - 1000 * 60 * 60 * 22, read: true },
  ];
  vfs.writeText(contactPathFile('com.nyx.mail', 'mail.json'), JSON.stringify(mail), 'application/json');

  // Clock alarms
  vfs.writeText(
    contactPathFile('com.nyx.clock', 'alarms.json'),
    JSON.stringify([{ id: 'a_1', time: '07:00', label: 'Wake up', enabled: false, days: [1, 2, 3, 4, 5], lastFired: '' }]),
    'application/json',
  );

  // Weather saved places
  vfs.writeText(
    contactPathFile('com.nyx.weather', 'places.json'),
    JSON.stringify([
      { id: 'p_lagos', name: 'Lagos', country: 'Nigeria', lat: 6.5244, lon: 3.3792 },
      { id: 'p_london', name: 'London', country: 'United Kingdom', lat: 51.5072, lon: -0.1276 },
      { id: 'p_nyc', name: 'New York', country: 'United States', lat: 40.7128, lon: -74.006 },
    ]),
    'application/json',
  );
}

export const seedPhotoSvg = artSvg;
export const seedPhotoDataUrl = (i: number): string => svgToDataUrl(artSvg(i));
