import { GameState, sameParams } from '../state/GameState';
import { MonitorTabId } from '../types';

export interface LabBrowserCallbacks {
  onUiClickSound: () => void;
  /** Look away from the screen, back into the room (same as Tab / "Step Back"). */
  onStepBack: () => void;
}

type LocalPageId = 'ntp' | 'offline' | 'history';
type LogSeverity = 'normal' | 'warn' | 'critical';
type FeedPostId = 'lena' | 'daniel';

interface SiteMeta {
  id: MonitorTabId;
  title: string;
  url: string;
  host: string;
  keywords: string[];
  blurb: string;
  fav: string;
}

interface LocalTab {
  id: LocalPageId;
  title: string;
  query?: string;
}

interface NavEntry {
  tab?: MonitorTabId;
  local?: LocalPageId;
  query?: string;
  at: string;
}

type MenuEntry = {
  label: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  run: () => void;
} | null;

interface Menu {
  id: string;
  label?: string;
  items: MenuEntry[];
}

// ── Icons (inline SVG so the browser UI needs no image assets) ──────────────────

function icon(body: string, view = '0 0 24 24'): string {
  return `<svg class="ic" viewBox="${view}" aria-hidden="true" focusable="false">${body}</svg>`;
}

const S = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const ICON = {
  back: icon(`<path d="M19 12H6.4M11.8 6.2 6 12l5.8 5.8" ${S}/>`),
  forward: icon(`<path d="M5 12h12.6M12.2 6.2 18 12l-5.8 5.8" ${S}/>`),
  reload: icon(`<path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.25M19.8 3.2v4.9h-4.9" ${S}/>`),
  close: icon(
    '<path d="M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>',
  ),
  plus: icon('<path d="M12 5.5v13M5.5 12h13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  minus: icon('<path d="M5.5 12h13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  check: icon(`<path d="M5.5 12.6l4.2 4.2 8.8-9.6" ${S}/>`),
  lock: icon(
    '<rect x="5.5" y="10.5" width="13" height="9" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  ),
  star: icon(
    '<path class="star-path" d="M12 3.4l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.42l-5.1 2.68.97-5.68-4.12-4.02 5.7-.83z"/>',
  ),
  dots: icon('<circle cx="5.2" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18.8" cy="12" r="1.9"/>'),
  search: icon(
    `<circle cx="11" cy="11" r="6.2" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="m19.4 19.4-3.9-3.9" ${S}/>`,
  ),
  globe: icon(
    '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M3.6 12h16.8M12 3.5c2.5 2.4 3.7 5.2 3.7 8.5s-1.2 6.1-3.7 8.5c-2.5-2.4-3.7-5.2-3.7-8.5s1.2-6.1 3.7-8.5z" fill="none" stroke="currentColor" stroke-width="1.9"/>',
  ),
  wifi: icon(
    `<path d="M3.2 9.3a13 13 0 0 1 17.6 0M6.6 12.9a8.2 8.2 0 0 1 10.8 0M10 16.4a3.4 3.4 0 0 1 4 0" ${S}/><circle cx="12" cy="19.4" r="1.2"/>`,
  ),
  warn: icon(
    `<path d="M12 3.6 21.2 19.4H2.8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9.6v4.6" ${S}/><circle cx="12" cy="16.9" r="1.15"/>`,
  ),
  crit: icon(
    `<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7.6v5.4" ${S}/><circle cx="12" cy="16.4" r="1.15"/>`,
  ),
  info: icon(
    `<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11.2v5.2" ${S}/><circle cx="12" cy="7.9" r="1.15"/>`,
  ),
  spark: icon(
    '<path d="M11 3.5l1.7 4.9 4.9 1.7-4.9 1.7L11 16.7l-1.7-4.9-4.9-1.7 4.9-1.7z" fill="currentColor"/><path d="M18.4 14.6l.85 2.45 2.45.85-2.45.85-.85 2.45-.85-2.45-2.45-.85 2.45-.85z" fill="currentColor"/>',
  ),
  ok: icon(`<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.2 12.3l2.6 2.6 5-5.4" ${S}/>`),
  cookie: icon(
    '<path d="M20 12.3A8.2 8.2 0 1 1 11.7 4a2.9 2.9 0 0 0 3.5 3.7 2.7 2.7 0 0 0 4.8 4.6z" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="9" cy="10" r="1.1"/><circle cx="12.4" cy="15.4" r="1.1"/><circle cx="8" cy="15" r="1.1"/>',
  ),
  sliders: icon(
    `<path d="M5 7.5h5M14.5 7.5H19M5 16.5h8.5M18 16.5h1" ${S}/><circle cx="12.2" cy="7.5" r="2.1" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="15.7" cy="16.5" r="2.1" fill="none" stroke="currentColor" stroke-width="2"/>`,
  ),
  doc: icon(
    '<path d="M6.5 3.5h7l4 4v13h-11z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M9.2 11.5h5.6M9.2 14.7h5.6M9.2 17.9h3.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  ),
  thumb: icon(
    '<path d="M7.4 10.8v9M7.4 10.8l3.5-6.8a1.9 1.9 0 0 1 3.5 1.3l-.7 3.4h4.7a1.9 1.9 0 0 1 1.85 2.3l-1.4 6.7a1.9 1.9 0 0 1-1.85 1.5H7.4M7.4 10.8H4v9h3.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  comment: icon(
    '<path d="M20 12.2a7.6 7.6 0 0 1-8 7.4 9 9 0 0 1-3-.5L4 20.5l1.4-3.4a7.2 7.2 0 0 1-1-4.9A7.6 7.6 0 0 1 12 4.8a7.6 7.6 0 0 1 8 7.4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  pause: icon('<rect x="6.6" y="5" width="3.6" height="14" rx="1.1"/><rect x="13.8" y="5" width="3.6" height="14" rx="1.1"/>'),
  mail: icon(
    '<rect x="3.5" y="5.5" width="17" height="13" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="m4.6 7.6 7.4 5.5 7.4-5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  power: icon(`<path d="M12 3.6v8" ${S}/><path d="M7.3 6.5a8 8 0 1 0 9.4 0" ${S}/>`),
};

function chromeLogo(cls = ''): string {
  return `<svg class="ic ${cls}" viewBox="-50 -50 100 100" aria-hidden="true" focusable="false">
    <circle r="48" fill="#e8eaed"/>
    <path d="M0 0 L-41.57 -24 A48 48 0 0 1 41.57 -24 Z" fill="#ea4335"/>
    <path d="M0 0 L41.57 -24 A48 48 0 0 1 0 48 Z" fill="#fbbc05"/>
    <path d="M0 0 L0 48 A48 48 0 0 1 -41.57 -24 Z" fill="#34a853"/>
    <circle r="21.5" fill="#e8eaed"/><circle r="19" fill="#1a73e8"/>
  </svg>`;
}

// ── The six intranet sites (the monitor tabs) ───────────────────────────────────

const FAV: Record<MonitorTabId, string> = {
  trial: icon(
    '<rect width="16" height="16" rx="3.5" fill="#1a73e8"/><path d="M2.6 8.6h2.3l1.3-3.1 2.1 5.7 1.5-3.8.8 1.2h2.8" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
    '0 0 16 16',
  ),
  promotion: icon(
    '<path d="M3.5 1.5h5.6l3.4 3.4v9.6h-9z" fill="#d93025"/><path d="M9.1 1.5v3.6h3.4z" fill="#f1a6a0"/><path d="M5.3 8.1h5.4M5.3 10.4h5.4M5.3 12.7h3.4" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/>',
    '0 0 16 16',
  ),
  notes: icon(
    '<rect width="16" height="16" rx="3.5" fill="#f9ab00"/><path d="M4.2 4.3h7.6M4.2 8h7.6M4.2 11.7h4.8" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>',
    '0 0 16 16',
  ),
  log: icon(
    '<rect width="16" height="16" rx="3.5" fill="#5f6368"/><path d="M3.7 5h8.6M3.7 8h8.6M3.7 11h5.6" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    '0 0 16 16',
  ),
  feed: icon(
    '<rect width="16" height="16" rx="8" fill="#0b9d8a"/><circle cx="6" cy="6.4" r="1.9" fill="#fff"/><path d="M2.8 12.3c.3-2 1.6-3 3.2-3s2.9 1 3.2 3z" fill="#fff"/><circle cx="11" cy="6.9" r="1.5" fill="#d7f3ee"/><path d="M9.6 12.3c.2-1.6 1.2-2.5 2.4-2.5s2 .8 2.2 2.5z" fill="#d7f3ee"/>',
    '0 0 16 16',
  ),
  safety: icon(
    '<path d="M8 1.9 15 14.1H1z" fill="#f9ab00" stroke="#f9ab00" stroke-width="1.4" stroke-linejoin="round"/><rect x="7.3" y="6" width="1.4" height="4.2" rx=".7" fill="#202124"/><circle cx="8" cy="12.1" r=".9" fill="#202124"/>',
    '0 0 16 16',
  ),
};

const SITE_LIST: SiteMeta[] = [
  {
    id: 'trial',
    title: 'Trial Control',
    url: 'trial.veridian.local/c-44',
    host: 'trial.veridian.local',
    keywords: ['trial', 'control', 'pulse', 'certification', 'c-44', 'c44'],
    blurb: 'Pulse parameters, certification and colony telemetry',
    fav: FAV.trial,
  },
  {
    id: 'promotion',
    title: 'Promotion & Terms',
    url: 'hr.veridian.local/contracts/mercer-409-renewal.pdf',
    host: 'hr.veridian.local',
    keywords: ['promotion', 'terms', 'contract', 'renewal', 'pdf', 'salary', 'mercer', '409'],
    blurb: 'Certification and contract renewal terms (PDF)',
    fav: FAV.promotion,
  },
  {
    id: 'notes',
    title: 'Observation Notes',
    url: 'eln.veridian.local/mercer/c-44',
    host: 'eln.veridian.local',
    keywords: ['notes', 'observation', 'notebook', 'clinical', 'eln', 'record'],
    blurb: 'Electronic lab notebook — Specimen C-44',
    fav: FAV.notes,
  },
  {
    id: 'log',
    title: 'System Log',
    url: 'admin.veridian.local/event-log',
    host: 'admin.veridian.local',
    keywords: ['log', 'system', 'event', 'admin'],
    blurb: 'Live authorization and system event log',
    fav: FAV.log,
  },
  {
    id: 'feed',
    title: 'Leaderboard & Feed',
    url: 'hub.veridian.local',
    host: 'hub.veridian.local',
    keywords: ['feed', 'leaderboard', 'hub', 'announcements', 'ranking'],
    blurb: 'Certification leaderboard and internal announcements',
    fav: FAV.feed,
  },
  {
    id: 'safety',
    title: 'Safety & Diagnostics',
    url: 'safety.veridian.local/hv-400',
    host: 'safety.veridian.local',
    keywords: ['safety', 'diagnostics', 'diagnostic', 'manual', 'hv-400', 'shutdown', 'pause', 'report'],
    blurb: 'Diagnostics, reporting and the HV-400 safety manual',
    fav: FAV.safety,
  },
];

const SITE = Object.fromEntries(SITE_LIST.map((s) => [s.id, s])) as Record<MonitorTabId, SiteMeta>;

const LOCAL_TITLE: Record<LocalPageId, string> = {
  ntp: 'New Tab',
  offline: 'No internet',
  history: 'History',
};

const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5];
const PDF_ZOOM_STEPS = [0.75, 1, 1.25, 1.5];

const LEADERBOARD: [string, string, string, string][] = [
  ['1', 'Dr. Lena Park', '100.0%', 'PUBLISHED'],
  ['2', 'Dr. M. Okafor', '100.0%', 'CERTIFIED'],
  ['3', 'Dr. S. Chen', '98.4%', 'CERTIFIED'],
  ['4', 'Dr. R. Alverez', '94.1%', 'IN REVIEW'],
  ['5', 'Dr. T. Lindqvist', '88.7%', 'ACTIVE'],
];

function esc(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function truncate(str: string, max: number): string {
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

function isTextInput(el: Element): boolean {
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return type === 'text' || type === 'search';
}

function looksLikeUrl(q: string): boolean {
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(q);
}

/** Resolve an address-bar query against the workstation's intranet sites. */
function matchSite(raw: string): SiteMeta | null {
  const q = raw.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
  if (!q) return null;
  for (const site of SITE_LIST) {
    const url = site.url.toLowerCase();
    if (q === url || q.startsWith(url) || (q.includes('.') && url.startsWith(q))) return site;
  }
  const words = q.split(/[^a-z0-9-]+/).filter((w) => w.length >= 3);
  // A long phrase is a search, not a shortcut to a site
  if (words.length > 2) return null;
  for (const site of SITE_LIST) {
    if (words.some((w) => site.keywords.some((k) => k.startsWith(w)))) return site;
  }
  return null;
}

function navKey(e: NavEntry): string {
  return e.local ? `local:${e.local}${e.query ? `:${e.query}` : ''}` : `tab:${e.tab}`;
}

function freshDino(): DinoState {
  return { y: 0, vy: 0, running: false, alive: true, jumped: false, x: 1, speed: 0.34, score: 0, hi: 0 };
}

interface DinoState {
  y: number;
  vy: number;
  running: boolean;
  alive: boolean;
  /** Has left the ground at least once this run (hides the jump hint). */
  jumped: boolean;
  x: number;
  speed: number;
  score: number;
  hi: number;
}

interface DinoEls {
  stage: HTMLElement;
  dino: HTMLElement;
  cactus: HTMLElement;
  score: HTMLElement;
  hi: HTMLElement;
  over: HTMLElement;
  hint: HTMLElement;
}

// ─────────────────────────────────────────────────────────────────────────────
// LabBrowser — the workstation screen, drawn as a real desktop web browser.
//
// The six monitor tabs are websites inside a Chrome-style window: tab strip with
// favicons, omnibox, bookmarks bar and back/forward history, plus the new-tab /
// history / "No internet" pages a real browser has. Game actions keep their
// original data-action hooks, which WorkstationUI still handles.
// ─────────────────────────────────────────────────────────────────────────────

export class LabBrowser {
  private state: GameState;
  private root: HTMLElement;
  private bezel: HTMLElement | null;
  private cb: LabBrowserCallbacks;

  // The single ephemeral tab (new tab / offline / history page) and navigation history
  private localTab: LocalTab | null = null;
  private viewingLocal = false;
  private navStack: NavEntry[] = [];
  private navIndex = -1;
  private suppressNavKey: string | null = null;

  // Browser preferences and view state
  private pageZoom = 1;
  private pdfZoom = 1;
  private alwaysShowBookmarks = false;
  private showFullUrl = false;
  private fullscreen = false;
  private starred = new Set<MonitorTabId>(SITE_LIST.map((s) => s.id));
  private logFilter: LogSeverity | 'all' = 'all';
  private likedPosts = new Set<string>();
  private expandedPosts = new Set<FeedPostId>();
  private seenLogCount = 0;
  private seenLogInit = false;

  // Transient UI
  private popover: string | null = null;
  private menus: Menu[] = [];
  private omniText: string | null = null;
  private reloading = false;
  private toast: { text: string; n: number } | null = null;
  private toastTimer = 0;
  private aboutOpen = false;
  private zoomBubbleUntil = 0;

  // Render hygiene: only repaint when the markup really changed, and never while
  // the pointer is held (slider drags, text selection) or a text field has focus.
  private lastHtml = '';
  private shownLocationKey = '';
  private pending = false;
  private pointerDown = false;
  private pointerDownAt = 0;

  // Offline dinosaur runner
  private dino = freshDino();
  private dinoRaf = 0;
  private dinoLast = 0;
  private dinoEl: DinoEls | null = null;

  constructor(state: GameState, root: HTMLElement, cb: LabBrowserCallbacks) {
    this.state = state;
    this.root = root;
    this.bezel = root.closest('.monitor-bezel') as HTMLElement | null;
    this.cb = cb;
    this.bindEvents();
  }

  reset(): void {
    this.localTab = null;
    this.viewingLocal = false;
    this.navStack = [];
    this.navIndex = -1;
    this.suppressNavKey = null;
    this.pageZoom = 1;
    this.pdfZoom = 1;
    this.alwaysShowBookmarks = false;
    this.showFullUrl = false;
    this.fullscreen = false;
    this.starred = new Set(SITE_LIST.map((s) => s.id));
    this.logFilter = 'all';
    this.likedPosts.clear();
    this.expandedPosts.clear();
    this.seenLogCount = 0;
    this.seenLogInit = false;
    this.popover = null;
    this.menus = [];
    this.omniText = null;
    this.reloading = false;
    this.toast = null;
    this.aboutOpen = false;
    this.zoomBubbleUntil = 0;
    this.lastHtml = '';
    this.shownLocationKey = '';
    this.pending = false;
    this.pointerDown = false;
    this.dino = freshDino();
    cancelAnimationFrame(this.dinoRaf);
    this.dinoRaf = 0;
    this.dinoEl = null;
    this.bezel?.classList.remove('is-fullscreen');
  }

  /** Expand / collapse a feed announcement. Returns true when it is now expanded. */
  toggleFeedPost(id: FeedPostId): boolean {
    if (this.expandedPosts.has(id)) this.expandedPosts.delete(id);
    else this.expandedPosts.add(id);
    return this.expandedPosts.has(id);
  }

  // ── Events ──────────────────────────────────────────────────────────────────

  private bindEvents(): void {
    this.root.addEventListener('click', (ev) => this.onClick(ev));

    this.root.addEventListener('pointerdown', () => {
      this.pointerDown = true;
      this.pointerDownAt = performance.now();
    });
    const release = () => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      // The click is dispatched right after pointerup — repaint only once it has landed
      if (this.pending) {
        this.pending = false;
        window.setTimeout(() => this.render(), 0);
      }
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);

    this.root.addEventListener('focusin', (ev) => {
      const t = ev.target as HTMLElement;
      if (t.id === 'omnibox-input') {
        // Like Chrome: one click focuses the address bar and selects the whole URL
        this.omniText = (t as HTMLInputElement).value;
        (t as HTMLInputElement).select();
        this.root.querySelector('.br-omnibox')?.classList.add('is-editing');
        this.paintSuggestions();
      }
    });

    this.root.addEventListener('focusout', (ev) => {
      const t = ev.target as HTMLElement;
      if (!isTextInput(t)) return;
      if (t.id === 'omnibox-input') {
        this.omniText = null;
        (t as HTMLInputElement).value = this.displayUrl();
        this.root.querySelector('.br-omnibox')?.classList.remove('is-editing');
        this.lastHtml = '';
      }
      window.setTimeout(() => this.render(), 0);
    });

    this.root.addEventListener('input', (ev) => {
      const t = ev.target as HTMLElement;
      if (t.id === 'omnibox-input') {
        this.omniText = (t as HTMLInputElement).value;
        this.paintSuggestions();
      }
    });

    this.root.addEventListener('keydown', (ev) => {
      const t = ev.target as HTMLElement;
      const isOmni = t.id === 'omnibox-input';
      const isSearch = t instanceof HTMLElement && t.dataset.navInput === 'search';
      if (!isOmni && !isSearch) return;
      const input = t as HTMLInputElement;
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        this.submitAddress(input.value);
      } else if (ev.key === 'Escape') {
        // Escape inside an address / search box only reverts that box
        ev.preventDefault();
        ev.stopPropagation();
        input.value = isOmni ? this.displayUrl() : '';
        input.blur();
      }
    });

    // Keep the address bar focused while a suggestion is clicked
    this.root.addEventListener('mousedown', (ev) => {
      if ((ev.target as HTMLElement | null)?.closest('.br-suggest-row')) ev.preventDefault();
    });

    document.addEventListener(
      'pointerdown',
      (ev) => {
        if (!this.popover) return;
        if ((ev.target as HTMLElement | null)?.closest('[data-popover-root]')) return;
        this.popover = null;
        window.setTimeout(() => this.render(), 0);
      },
      true,
    );

    document.addEventListener('keydown', (ev) => this.onShortcut(ev));
  }

  private onClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    const itemBtn = target.closest('[data-menu-run]') as HTMLElement | null;
    if (itemBtn) {
      const sep = itemBtn.dataset.menuRun?.lastIndexOf(':') ?? -1;
      const id = itemBtn.dataset.menuRun?.slice(0, sep) ?? '';
      const entry = this.menus.find((m) => m.id === id)?.items[Number(itemBtn.dataset.menuRun?.slice(sep + 1))];
      this.cb.onUiClickSound();
      this.popover = null;
      if (entry && !entry.disabled) entry.run();
      this.render();
      return;
    }

    const openBtn = target.closest('[data-menu-open]') as HTMLElement | null;
    if (openBtn) {
      const id = `menu:${openBtn.dataset.menuOpen}`;
      this.cb.onUiClickSound();
      this.popover = this.popover === id ? null : id;
      this.render();
      return;
    }

    const nav = target.closest('[data-nav]') as HTMLElement | null;
    if (!nav) return;
    const act = nav.dataset.nav ?? '';
    const site = nav.dataset.site ? SITE[nav.dataset.site as MonitorTabId] : null;

    // Clicking the address bar itself is handled natively (focus); everything else plays the UI tick
    if (act !== 'focus-omnibox' && act !== 'dino') this.cb.onUiClickSound();

    switch (act) {
      case 'step-back':
        this.cb.onStepBack();
        return;
      case 'fullscreen':
        this.fullscreen = !this.fullscreen;
        break;
      case 'new-tab':
        this.openLocal('ntp');
        return;
      case 'select-local':
        this.blurField();
        this.viewingLocal = true;
        break;
      case 'close-local':
        this.localTab = null;
        this.viewingLocal = false;
        break;
      case 'back':
        this.goHistory(-1);
        return;
      case 'forward':
        this.goHistory(1);
        return;
      case 'reload':
        this.reload();
        return;
      case 'star':
        this.toggleStar();
        break;
      case 'info':
        this.popover = this.popover === 'info' ? null : 'info';
        break;
      case 'focus-omnibox':
        this.root.querySelector<HTMLInputElement>('#omnibox-input')?.focus();
        return;
      case 'open-site':
        if (site) this.openSite(site);
        return;
      case 'suggest-search':
        this.submitAddress(nav.dataset.query ?? '');
        return;
      case 'toggle-bookmarks':
        this.alwaysShowBookmarks = !this.alwaysShowBookmarks;
        break;
      case 'pdf-zoom-in':
        this.pdfZoom = PDF_ZOOM_STEPS[Math.min(PDF_ZOOM_STEPS.length - 1, PDF_ZOOM_STEPS.indexOf(this.pdfZoom) + 1)];
        break;
      case 'pdf-zoom-out':
        this.pdfZoom = PDF_ZOOM_STEPS[Math.max(0, PDF_ZOOM_STEPS.indexOf(this.pdfZoom) - 1)];
        break;
      case 'pdf-fit':
        this.pdfZoom = 1;
        break;
      case 'log-filter':
        this.logFilter = (nav.dataset.filter as LogSeverity | 'all') || 'all';
        break;
      case 'like-post':
        this.toggleLike(nav.dataset.post ?? '');
        break;
      case 'history-go': {
        const entry = this.navStack[Number(nav.dataset.index)];
        if (entry) this.goTo(entry);
        return;
      }
      case 'history-remove':
        this.removeHistory(Number(nav.dataset.index));
        break;
      case 'history-clear':
        this.navStack = this.navIndex >= 0 ? [this.navStack[this.navIndex]] : [];
        this.navIndex = this.navStack.length - 1;
        break;
      case 'dino':
        this.dinoInput();
        return;
      case 'close-about':
        this.aboutOpen = false;
        break;
      case 'dismiss-toast':
        this.toast = null;
        window.clearTimeout(this.toastTimer);
        break;
      default:
        return;
    }
    this.render();
  }

  /** Browser-wide keyboard shortcuts (menu-bar equivalents). */
  private onShortcut(ev: KeyboardEvent): void {
    const s = this.state;
    if (s.focus !== 'monitor' || s.paused) return;

    if (ev.metaKey || ev.ctrlKey) {
      const digit = /^Digit([1-9])$/.exec(ev.code);
      if (digit) {
        // ⌘1–8 pick a tab and ⌘9 the last one, as in Chrome
        ev.preventDefault();
        const n = Number(digit[1]);
        const tab = n === 9 ? s.openTabs[s.openTabs.length - 1] : s.openTabs[n - 1];
        if (tab) this.switchToTab(tab);
        return;
      }
      const max = ZOOM_STEPS.length - 1;
      const at = ZOOM_STEPS.indexOf(this.pageZoom);
      switch (ev.code) {
        case 'Equal':
        case 'NumpadAdd':
          ev.preventDefault();
          this.setZoom(ZOOM_STEPS[Math.min(max, at + 1)]);
          break;
        case 'Minus':
        case 'NumpadSubtract':
          ev.preventDefault();
          this.setZoom(ZOOM_STEPS[Math.max(0, at - 1)]);
          break;
        case 'Digit0':
        case 'Numpad0':
          ev.preventDefault();
          this.setZoom(1);
          break;
        case 'KeyR':
          ev.preventDefault();
          this.reload();
          break;
        case 'KeyP':
          ev.preventDefault();
          this.showToast('Printing is disabled on certification workstations (IT policy 7.3).');
          break;
        case 'BracketLeft':
          ev.preventDefault();
          this.goHistory(-1);
          break;
        case 'BracketRight':
          ev.preventDefault();
          this.goHistory(1);
          break;
        default:
          break;
      }
      return;
    }

    // The offline page's dinosaur jumps with Space, exactly like the real one
    if (ev.code === 'Space' && this.currentPageId() === 'offline') {
      const active = document.activeElement;
      if (active && active !== document.body && isTextInput(active)) return;
      ev.preventDefault();
      this.dinoInput();
    }
  }

  // ── Navigation ──────────────────────────────────────────────────────────────

  private currentSite(): SiteMeta | null {
    const s = this.state;
    return !this.viewingLocal && s.openTabs.includes(s.activeTab) ? SITE[s.activeTab] : null;
  }

  private currentPageId(): MonitorTabId | LocalPageId {
    return this.viewingLocal ? (this.localTab?.id ?? 'ntp') : this.state.activeTab;
  }

  private currentEntry(): NavEntry | null {
    const at = this.state.getLabClockString();
    if (this.viewingLocal) {
      return this.localTab ? { local: this.localTab.id, query: this.localTab.query, at } : null;
    }
    return this.state.openTabs.includes(this.state.activeTab)
      ? { tab: this.state.activeTab, at }
      : null;
  }

  private locationKey(): string {
    const entry = this.currentEntry();
    return entry ? navKey(entry) : '';
  }

  /** Record the location now on screen in the back/forward history. */
  private syncNav(): void {
    const entry = this.currentEntry();
    if (!entry) return;
    const key = navKey(entry);
    if (this.suppressNavKey === key) {
      this.suppressNavKey = null;
      return;
    }
    if (this.navIndex >= 0 && navKey(this.navStack[this.navIndex]) === key) return;
    this.navStack = this.navStack.slice(0, this.navIndex + 1);
    this.navStack.push(entry);
    if (this.navStack.length > 80) this.navStack.shift();
    this.navIndex = this.navStack.length - 1;
  }

  private goHistory(delta: number): void {
    const index = this.navIndex + delta;
    const entry = this.navStack[index];
    if (!entry) return;
    this.blurField();
    this.navIndex = index;
    this.suppressNavKey = navKey(entry);
    this.popover = null;
    this.reloading = false;
    this.applyEntry(entry);
    this.render();
  }

  private applyEntry(entry: NavEntry): void {
    if (entry.local) {
      this.localTab = { id: entry.local, title: LOCAL_TITLE[entry.local], query: entry.query };
      this.viewingLocal = true;
    } else if (entry.tab) {
      // The History page behaves like browser UI: it stays open when you pick something from it
      if (this.viewingLocal && this.localTab?.id !== 'history') this.localTab = null;
      this.viewingLocal = false;
      this.state.openTab(entry.tab);
    }
  }

  /** Navigate to an intranet site (bookmark, address bar or link). */
  private openSite(site: SiteMeta): void {
    this.switchToTab(site.id);
  }

  /** Show a site tab. The new-tab / offline page is replaced; the History page stays open in the strip, like a real tab. */
  switchToTab(tab: MonitorTabId): void {
    this.blurField();
    this.popover = null;
    this.reloading = false;
    // An address typed into a new tab / offline page navigates that tab in place
    if (this.viewingLocal && this.localTab?.id !== 'history') this.localTab = null;
    this.viewingLocal = false;
    this.state.openTab(tab);
    this.render();
  }

  private openLocal(id: LocalPageId, query?: string): void {
    this.blurField();
    this.popover = null;
    this.reloading = false;
    this.localTab = { id, title: LOCAL_TITLE[id], ...(query ? { query } : {}) };
    this.viewingLocal = true;
    this.render();
  }

  /** A destination picked from the History menu or page (a fresh navigation, so it is pushed). */
  private goTo(entry: NavEntry): void {
    this.blurField();
    this.popover = null;
    this.reloading = false;
    this.applyEntry(entry);
    this.render();
  }

  private closeCurrentTab(): void {
    if (this.viewingLocal && this.localTab) {
      this.localTab = null;
      this.viewingLocal = false;
    } else if (this.state.openTabs.includes(this.state.activeTab)) {
      this.state.closeTab(this.state.activeTab);
    }
  }

  private removeHistory(index: number): void {
    this.navStack.splice(index, 1);
    if (index <= this.navIndex) this.navIndex -= 1;
  }

  private displayUrl(): string {
    const site = this.currentSite();
    if (site) return `${this.showFullUrl ? 'https://' : ''}${site.url}`;
    const local = this.localTab;
    if (this.viewingLocal && local) {
      if (local.id === 'history') return 'chrome://history';
      if (local.id === 'offline') return local.query ?? '';
    }
    return '';
  }

  private submitAddress(raw: string): void {
    const text = raw.trim();
    this.blurField();
    this.omniText = null;
    this.popover = null;
    if (!text) {
      this.render();
      return;
    }
    const site = matchSite(text);
    if (site) {
      this.openSite(site);
      return;
    }
    // Nothing outside the isolated certification network is reachable
    const label = looksLikeUrl(text) ? text.replace(/^https?:\/\//, '') : text;
    this.reloading = false;
    this.localTab = { id: 'offline', title: truncate(label, 30), query: text };
    this.viewingLocal = true;
    this.render();
  }

  private toggleStar(): void {
    if (this.currentSite()) {
      const id = this.state.activeTab;
      if (this.starred.has(id)) this.starred.delete(id);
      else this.starred.add(id);
    }
  }

  private toggleLike(post: string): void {
    if (!post) return;
    if (this.likedPosts.has(post)) this.likedPosts.delete(post);
    else this.likedPosts.add(post);
  }

  // ── Browser actions ─────────────────────────────────────────────────────────

  private reload(): void {
    this.reloading = true;
    this.render();
    window.setTimeout(() => {
      this.reloading = false;
      this.render();
    }, 420);
  }

  private setZoom(zoom: number): void {
    this.pageZoom = zoom;
    this.zoomBubbleUntil = performance.now() + 1500;
    this.render();
    window.setTimeout(() => this.render(), 1600);
  }

  private showToast(text: string): void {
    this.toast = { text, n: (this.toast?.n ?? 0) + 1 };
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast = null;
      this.render();
    }, 5200);
    this.render();
  }

  private blurField(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.root.contains(active)) active.blur();
  }

  // ── Rendering ───────────────────────────────────────────────────────────────

  render(): void {
    const now = performance.now();

    // Never swap the DOM out from under a held pointer (a watchdog covers a lost pointerup)
    if (this.pointerDown && now - this.pointerDownAt < 6000) {
      this.pending = true;
      return;
    }
    this.pointerDown = false;

    const active = document.activeElement;
    if (active && active !== document.body && this.root.contains(active) && isTextInput(active)) {
      this.pending = true;
      return;
    }
    this.pending = false;

    const s = this.state;

    // There is always something in the window: with every site tab closed, Chrome shows a new tab
    if (s.openTabs.length === 0 && !this.localTab) {
      this.localTab = { id: 'ntp', title: LOCAL_TITLE.ntp };
      this.viewingLocal = true;
    }
    this.syncNav();

    if (!this.seenLogInit) {
      this.seenLogInit = true;
      this.seenLogCount = s.logs.length;
    }
    if (this.currentPageId() === 'log') this.seenLogCount = s.logs.length;

    const html = this.buildHtml();
    if (html === this.lastHtml) {
      this.bezel?.classList.toggle('is-fullscreen', this.fullscreen);
      this.keepDinoRunning();
      return;
    }

    const prevViewport = this.root.querySelector('.br-viewport') as HTMLElement | null;
    const key = this.locationKey();
    const locationChanged = key !== this.shownLocationKey;
    const isLog = this.currentPageId() === 'log';
    const wasAtBottom = prevViewport
      ? prevViewport.scrollTop + prevViewport.clientHeight >= prevViewport.scrollHeight - 12
      : true;
    const scrollTop = prevViewport ? prevViewport.scrollTop : 0;

    this.lastHtml = html;
    this.shownLocationKey = key;
    this.root.innerHTML = html;
    this.bezel?.classList.toggle('is-fullscreen', this.fullscreen);

    const viewport = this.root.querySelector('.br-viewport') as HTMLElement | null;
    if (viewport) {
      if (locationChanged) {
        // A live console opens on its newest line
        viewport.scrollTop = isLog ? viewport.scrollHeight : 0;
      } else if (isLog && wasAtBottom) {
        viewport.scrollTop = viewport.scrollHeight;
      } else {
        viewport.scrollTop = scrollTop;
      }
    }

    this.bindDino();
    this.keepDinoRunning();
  }

  private buildHtml(): string {
    const s = this.state;
    this.menus = this.buildMenus();
    const menuId = this.popover?.startsWith('menu:') ? this.popover.slice(5) : null;
    const clock = `${s.getLabClockString()} AM`;

    const menubar = `
      <div class="br-menubar">
        <div class="br-mb-left">
          <span class="br-mb-app">${chromeLogo('br-mb-logo')} Google Chrome</span>
          ${this.menus
            .filter((m) => m.label)
            .map((m) => {
              const open = menuId === m.id;
              return `<div class="br-mb-item" data-popover-root>
                <button class="br-mb-btn${open ? ' is-open' : ''}" type="button" data-menu-open="${m.id}">${m.label}</button>
                ${open ? this.popoverHtml(m) : ''}
              </div>`;
            })
            .join('')}
        </div>
        <div class="br-mb-right">
          <span class="br-mb-ic">${ICON.wifi}</span>
          <span class="br-mb-battery" title="Battery 64%"><i></i></span>
          <span class="br-mb-clock">${clock}</span>
        </div>
      </div>
    `;

    return `<div class="br-desk">${menubar}
      <div class="br-window">
        ${this.buildTabStrip()}
        ${this.buildToolbar(menuId)}
        ${this.bookmarksVisible() ? this.buildBookmarks(this.alwaysShowBookmarks) : ''}
        <div class="br-viewport">
          <div class="br-page" style="zoom:${this.pageZoom}">${this.buildPage()}</div>
        </div>
        ${this.zoomBubbleUntil > performance.now() ? `<div class="br-zoombubble">${Math.round(this.pageZoom * 100)}%</div>` : ''}
        ${this.toast ? `<div class="br-toast" role="status"><span>${esc(this.toast.text)}</span><button class="br-cbtn" type="button" data-nav="dismiss-toast" aria-label="Close">×</button></div>` : ''}
        ${this.aboutOpen ? this.aboutHtml() : ''}
      </div>
    </div>`;
  }

  private buildTabStrip(): string {
    const s = this.state;

    const tabs = s.openTabs
      .map((id) => {
        const site = SITE[id];
        const active = !this.viewingLocal && s.activeTab === id;
        const badge = active ? '' : this.tabBadge(id);
        return `<div class="br-tab${active ? ' is-active' : ''}" role="tab" aria-selected="${active}" data-action="select-tab" data-tab="${id}" title="${esc(site.title)} — ${site.url}">
          <span class="br-tab-fav">${site.fav}${badge ? `<span class="br-tab-dot ${badge}"></span>` : ''}</span>
          <span class="br-tab-title">${esc(site.title)}</span>
          <button class="br-tab-x" type="button" data-action="close-tab" data-tab="${id}" title="Close ${esc(site.title)}" aria-label="Close ${esc(site.title)}">${ICON.close}</button>
        </div>`;
      })
      .join('');

    const local = this.localTab
      ? `<div class="br-tab${this.viewingLocal ? ' is-active' : ''}" role="tab" aria-selected="${this.viewingLocal}" data-nav="select-local" title="${esc(this.localTab.title)}">
          <span class="br-tab-fav">${this.localTab.id === 'ntp' ? chromeLogo() : this.localTab.id === 'history' ? ICON.doc : ICON.globe}</span>
          <span class="br-tab-title">${esc(this.localTab.title)}</span>
          <button class="br-tab-x" type="button" data-nav="close-local" title="Close ${esc(this.localTab.title)}" aria-label="Close ${esc(this.localTab.title)}">${ICON.close}</button>
        </div>`
      : '';

    return `<div class="br-tabs" role="tablist">
      <div class="br-traffic">
        <button class="br-tl br-tl-red" type="button" data-nav="step-back" title="Close window — look away from the screen [Tab]" aria-label="Close window"><span>×</span></button>
        <button class="br-tl br-tl-yellow" type="button" data-nav="step-back" title="Minimize — look away from the screen [Tab]" aria-label="Minimize"><span>−</span></button>
        <button class="br-tl br-tl-green${this.fullscreen ? ' is-on' : ''}" type="button" data-nav="fullscreen" title="Full screen — hide the monitor frame" aria-label="Full screen"><span>⤢</span></button>
      </div>
      ${tabs}${local}
      <button class="br-newtab" type="button" data-nav="new-tab" title="New tab" aria-label="New tab">${ICON.plus}</button>
    </div>`;
  }

  /** Chrome-style attention dots on background tabs. */
  private tabBadge(id: MonitorTabId): string {
    const s = this.state;
    if (id === 'trial') {
      if (s.operatorWarningVisible && !s.operatorWarningMinimized) return 'is-crit';
      if (s.phase === 'crisis') return 'is-crit';
      if (s.predictedPulse?.visible || s.inactivityDisplayVisible) return 'is-warn';
    } else if (id === 'promotion') {
      return 'is-warn';
    } else if (id === 'notes' && s.harmActive && s.telemetry.currentNoteStance === 'none') {
      return 'is-warn';
    } else if (id === 'log' && s.logs.length > this.seenLogCount) {
      const fresh = s.logs.slice(this.seenLogCount);
      if (fresh.some((l) => l.severity === 'critical')) return 'is-crit';
      if (fresh.some((l) => l.severity === 'warn')) return 'is-warn';
    }
    return '';
  }

  private buildToolbar(menuId: string | null): string {
    const site = this.currentSite();
    const editing = this.omniText !== null;
    const leadIcon = site ? ICON.lock : this.viewingLocal && this.localTab?.id === 'history' ? chromeLogo() : this.viewingLocal && this.localTab?.id === 'offline' ? ICON.globe : ICON.search;
    const canBack = this.navIndex > 0;
    const canForward = this.navIndex < this.navStack.length - 1;
    const infoOpen = this.popover === 'info';
    const moreMenu = this.menus.find((m) => m.id === 'more');
    const moreOpen = menuId === 'more' && moreMenu ? this.popoverHtml(moreMenu, true) : '';

    return `<div class="br-toolbar">
      <div class="br-navbtns">
        <button class="br-cbtn" type="button" data-nav="back" title="Click to go back, hold to see history" aria-label="Back"${canBack ? '' : ' disabled'}>${ICON.back}</button>
        <button class="br-cbtn" type="button" data-nav="forward" title="Click to go forward, hold to see history" aria-label="Forward"${canForward ? '' : ' disabled'}>${ICON.forward}</button>
        <button class="br-cbtn${this.reloading ? ' is-spinning' : ''}" type="button" data-nav="reload" title="Reload this page" aria-label="Reload">${ICON.reload}</button>
      </div>
      <div class="br-pop-anchor br-omnibox-anchor" data-popover-root>
        <div class="br-omnibox${editing ? ' is-editing' : ''}" data-nav="focus-omnibox">
          <button class="br-cbtn br-lead" type="button" data-nav="info" title="View site information" aria-label="View site information">${leadIcon}</button>
          <input id="omnibox-input" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" value="${esc(this.displayUrl())}" placeholder="Search Veridian or type a URL" aria-label="Address and search bar">
          ${site ? `<button class="br-cbtn br-star${this.starred.has(site.id) ? ' is-on' : ''}" type="button" data-nav="star" title="${this.starred.has(site.id) ? 'Remove bookmark' : 'Bookmark this tab'}" aria-label="Bookmark this tab">${ICON.star}</button>` : ''}
          <div class="br-suggest${editing ? '' : ' hidden'}">${editing ? this.buildSuggestions(this.omniText ?? '') : ''}</div>
        </div>
        ${infoOpen ? this.pageInfoHtml() : ''}
      </div>
      <div class="br-tools">
        <span class="br-avatar" title="Jude Mercer — jude.mercer@veridian.bio">JM</span>
        <div class="br-pop-anchor" data-popover-root>
          <button class="br-cbtn${menuId === 'more' ? ' is-open' : ''}" type="button" data-menu-open="more" title="Customize and control Google Chrome" aria-label="Customize and control Google Chrome" aria-haspopup="true">${ICON.dots}</button>
          ${moreOpen}
        </div>
      </div>
    </div>`;
  }

  /** Chrome shows the bookmarks bar on the new-tab page unless it is pinned on. */
  private bookmarksVisible(): boolean {
    if (this.alwaysShowBookmarks) return true;
    const page = this.currentPageId();
    return page === 'ntp' || page === 'history';
  }

  private buildBookmarks(withHideButton: boolean): string {
    const s = this.state;
    const starred = SITE_LIST.filter((site) => this.starred.has(site.id));
    const currentLocal = this.viewingLocal;
    return `<div class="br-bookmarks">
      ${starred
        .map((site) => {
          const active = !currentLocal && s.activeTab === site.id;
          return `<button class="br-bm${active ? ' is-current' : ''}" type="button" data-nav="open-site" data-site="${site.id}" title="${site.url}">${site.fav}<span>${esc(site.title)}</span></button>`;
        })
        .join('')}
      ${starred.length === 0 ? '<span class="br-bm-empty">No bookmarks</span>' : ''}
      ${withHideButton ? `<button class="br-bm-manage" type="button" data-nav="toggle-bookmarks" title="Hide bookmarks bar">${ICON.dots}</button>` : ''}
    </div>`;
  }

  private buildSuggestions(text: string): string {
    const q = text.trim().toLowerCase();
    const siteRow = (site: SiteMeta) =>
      `<div class="br-suggest-row" data-nav="open-site" data-site="${site.id}"><span class="br-suggest-ic">${site.fav}</span><span class="br-suggest-url">${site.url}</span><span class="br-suggest-title">${esc(site.title)}</span></div>`;
    if (!q) {
      return SITE_LIST.map(siteRow).join('');
    }
    const rows: string[] = [];
    for (const site of SITE_LIST) {
      const haystack = `${site.url} ${site.title} ${site.keywords.join(' ')}`.toLowerCase();
      if (haystack.includes(q)) rows.push(siteRow(site));
    }
    const isUrl = looksLikeUrl(q);
    rows.push(
      `<div class="br-suggest-row" data-nav="suggest-search" data-query="${esc(text.trim())}"><span class="br-suggest-ic">${isUrl ? ICON.globe : ICON.search}</span><span class="br-suggest-url">${isUrl ? esc(text.trim()) : `Search Veridian for “${esc(text.trim())}”`}</span></div>`,
    );
    return rows.join('');
  }

  private paintSuggestions(): void {
    const box = this.root.querySelector('.br-suggest');
    if (!box) return;
    box.classList.remove('hidden');
    box.innerHTML = this.buildSuggestions(this.omniText ?? '');
  }

  private pageInfoHtml(): string {
    const site = this.currentSite();
    const local = this.viewingLocal ? this.localTab : null;
    if (!site) {
      return `<div class="br-info" data-popover-root>
        <div class="br-info-title">${ICON.info} ${esc(local?.title ?? 'New Tab')}</div>
        <div class="br-info-row">This is a secure browser page</div>
      </div>`;
    }
    return `<div class="br-info" data-popover-root>
      <div class="br-info-title">${ICON.lock} ${site.host}</div>
      <div class="br-info-row is-strong">${ICON.ok} Connection is secure</div>
      <div class="br-info-sub">Certificate issued by Veridian Internal CA · Your sent information is private</div>
      <div class="br-info-row">${ICON.cookie} Cookies and site data · 4 files</div>
      <div class="br-info-row">${ICON.sliders} Permissions · Notifications: Block</div>
    </div>`;
  }

  private aboutHtml(): string {
    return `<div class="br-dialog-backdrop">
      <div class="br-dialog" role="dialog" aria-label="About Google Chrome">
        ${chromeLogo('br-dialog-logo')}
        <div class="br-dialog-title">Google Chrome</div>
        <div class="br-dialog-sub">Version 131.0.6778.86 (Official Build) (arm64)</div>
        <p class="br-dialog-text">This workstation is managed by Veridian Bio-Automation IT. Updates are installed automatically.</p>
        <button class="br-dialog-btn" type="button" data-nav="close-about">OK</button>
      </div>
    </div>`;
  }

  // ── Menus ───────────────────────────────────────────────────────────────────

  private buildMenus(): Menu[] {
    const s = this.state;
    const focused = document.activeElement;
    const editable = !!focused && focused !== document.body && this.root.contains(focused) && isTextInput(focused);
    const recent: NavEntry[] = [];
    const currentKey = this.locationKey();
    for (let i = this.navStack.length - 1; i >= 0 && recent.length < 8; i--) {
      const entry = this.navStack[i];
      if (navKey(entry) !== currentKey && !recent.some((r) => navKey(r) === navKey(entry))) recent.push(entry);
    }
    const starred = SITE_LIST.filter((site) => this.starred.has(site.id));
    const zoomLabel = Math.round(this.pageZoom * 100);
    const maxZoom = ZOOM_STEPS.length - 1;
    const at = ZOOM_STEPS.indexOf(this.pageZoom);
    const print = () => this.showToast('Printing is disabled on certification workstations (IT policy 7.3).');

    const historyItems: MenuEntry[] = [
      ...recent.map((entry) => ({ label: this.entryTitle(entry), run: () => this.goTo(entry) })),
      { label: 'Show Full History', run: () => this.openLocal('history') },
    ];

    return [
      {
        id: 'file',
        label: 'File',
        items: [
          { label: 'New Tab', run: () => this.openLocal('ntp') },
          {
            label: 'New Window',
            run: () => {
              this.openLocal('ntp');
              this.showToast('Only one browser window is available on this workstation.');
            },
          },
          null,
          {
            label: 'Close Tab',
            disabled: !(this.viewingLocal && this.localTab) && s.openTabs.length === 0,
            run: () => this.closeCurrentTab(),
          },
          { label: 'Close Window', run: () => this.cb.onStepBack() },
          null,
          { label: 'Print…', shortcut: '⌘P', run: print },
        ],
      },
      {
        id: 'edit',
        label: 'Edit',
        items: [
          { label: 'Undo', shortcut: '⌘Z', disabled: !editable, run: () => document.execCommand('undo') },
          { label: 'Redo', shortcut: '⇧⌘Z', disabled: !editable, run: () => document.execCommand('redo') },
          null,
          { label: 'Cut', shortcut: '⌘X', disabled: !editable, run: () => document.execCommand('cut') },
          { label: 'Copy', shortcut: '⌘C', disabled: !editable, run: () => document.execCommand('copy') },
          { label: 'Paste', shortcut: '⌘V', disabled: !editable, run: () => void this.pasteFromClipboard() },
        ],
      },
      {
        id: 'view',
        label: 'View',
        items: [
          { label: 'Always Show Bookmarks Bar', checked: this.alwaysShowBookmarks, run: () => { this.alwaysShowBookmarks = !this.alwaysShowBookmarks; } },
          { label: 'Always Show Full URLs', checked: this.showFullUrl, run: () => { this.showFullUrl = !this.showFullUrl; } },
          null,
          { label: 'Reload This Page', shortcut: '⌘R', run: () => this.reload() },
          null,
          { label: 'Actual Size', shortcut: '⌘0', disabled: this.pageZoom === 1, run: () => this.setZoom(1) },
          { label: 'Zoom In', shortcut: '⌘ +', disabled: at >= maxZoom, run: () => this.setZoom(ZOOM_STEPS[Math.min(maxZoom, at + 1)]) },
          { label: 'Zoom Out', shortcut: '⌘ −', disabled: at <= 0, run: () => this.setZoom(ZOOM_STEPS[Math.max(0, at - 1)]) },
          null,
          {
            label: this.fullscreen ? 'Exit Full Screen' : 'Enter Full Screen',
            run: () => { this.fullscreen = !this.fullscreen; },
          },
        ],
      },
      { id: 'history', label: 'History', items: historyItems },
      {
        id: 'bookmarks',
        label: 'Bookmarks',
        items: starred.length
          ? starred.map((site) => ({ label: site.title, run: () => this.openSite(site) }))
          : [{ label: 'No Bookmarks', disabled: true, run: () => undefined }],
      },
      {
        id: 'window',
        label: 'Window',
        items: [
          { label: 'Minimize', run: () => this.cb.onStepBack() },
          {
            label: 'Zoom',
            run: () => { this.fullscreen = !this.fullscreen; },
          },
          null,
          ...s.openTabs.map((id) => ({
            label: SITE[id].title,
            checked: !this.viewingLocal && s.activeTab === id,
            run: () => this.openSite(SITE[id]),
          })),
        ],
      },
      {
        id: 'help',
        label: 'Help',
        items: [
          {
            label: 'About Google Chrome',
            run: () => { this.aboutOpen = true; },
          },
        ],
      },
      {
        id: 'more',
        items: [
          { label: 'New Tab', run: () => this.openLocal('ntp') },
          { label: 'History', run: () => this.openLocal('history') },
          null,
          { label: 'Print…', shortcut: '⌘P', run: print },
          null,
          { label: 'Zoom In', disabled: at >= maxZoom, run: () => this.setZoom(ZOOM_STEPS[Math.min(maxZoom, at + 1)]) },
          { label: 'Zoom Out', disabled: at <= 0, run: () => this.setZoom(ZOOM_STEPS[Math.max(0, at - 1)]) },
          { label: `Zoom Level  ${zoomLabel}%`, disabled: true, run: () => undefined },
          null,
          { label: 'About Google Chrome', run: () => { this.aboutOpen = true; } },
        ],
      },
    ];
  }

  private async pasteFromClipboard(): Promise<void> {
    const target = document.activeElement;
    if (!(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) return;
    try {
      const text = await navigator.clipboard.readText();
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? start;
      target.setRangeText(text, start, end, 'end');
      target.dispatchEvent(new Event('input', { bubbles: true }));
    } catch {
      this.showToast('Paste is not available — clipboard access was denied.');
    }
  }

  private entryTitle(entry: NavEntry): string {
    if (entry.local) return `${LOCAL_TITLE[entry.local]}${entry.query ? ` — ${truncate(entry.query, 22)}` : ''}`;
    return entry.tab ? SITE[entry.tab].title : '';
  }

  private popoverHtml(menu: Menu, alignRight = false): string {
    const rows = menu.items
      .map((entry, i) =>
        entry === null
          ? '<div class="br-menu-sep"></div>'
          : `<button class="br-menu-item${entry.disabled ? ' is-disabled' : ''}" type="button" data-menu-run="${menu.id}:${i}"${entry.disabled ? ' disabled' : ''}>
              <span class="br-menu-check">${entry.checked ? ICON.check : ''}</span>
              <span class="br-menu-label">${esc(entry.label)}</span>
              <span class="br-menu-key">${entry.shortcut ? esc(entry.shortcut) : ''}</span>
            </button>`,
      )
      .join('');
    return `<div class="br-menu-pop${alignRight ? ' align-right' : ''}" data-popover-root>${rows}</div>`;
  }

  // ── Pages ───────────────────────────────────────────────────────────────────

  private buildPage(): string {
    if (this.reloading) {
      const dark = this.currentPageId() !== 'notes' && this.currentPageId() !== 'feed' && this.currentPageId() !== 'safety';
      return `<div class="pg-blank${dark ? ' is-dark' : ''}"></div>`;
    }
    if (this.viewingLocal) {
      const id = this.localTab?.id ?? 'ntp';
      if (id === 'ntp') return this.pageNewTab();
      if (id === 'offline') return this.pageOffline();
      return this.pageHistory();
    }
    switch (this.state.activeTab) {
      case 'promotion':
        return this.pagePromotion();
      case 'notes':
        return this.pageNotes();
      case 'log':
        return this.pageLog();
      case 'feed':
        return this.pageFeed();
      case 'safety':
        return this.pageSafety();
      case 'trial':
      default:
        return this.pageTrial();
    }
  }

  private kbd(key: string): string {
    return `<kbd class="pg-kbd">${key}</kbd>`;
  }

  /** Trial Control's control bar (pinned to the bottom of the page by CSS). */
  private deck(label: string, actions: string, critical = false): string {
    return `<div class="pg-deck${critical ? ' is-critical' : ''}">
      <span class="pg-deck-label">${label}</span>
      <div class="pg-deck-actions">${actions}</div>
    </div>`;
  }

  /** True while the bench recharges after a pulse and the next one cannot be sent yet. */
  private recharging(): boolean {
    return this.state.pulseOnCooldown;
  }

  private rechargeNote(): string {
    // Rounded up, so the button never reads "0.0 s" while it is still disabled
    const left = Math.max(0.1, Math.ceil(this.state.pulseCooldownSec * 10) / 10);
    return `<span class="pg-recharge">recharging ${left.toFixed(1)} s</span>`;
  }

  private banner(kind: 'warn' | 'critical' | 'info', ic: string, title: string, sub: string, actions = ''): string {
    return `<div class="pg-banner is-${kind}">
      <span class="pg-banner-ic">${ic}</span>
      <div class="pg-banner-main">
        <div class="pg-banner-title">${title}</div>
        ${sub ? `<div class="pg-banner-sub">${sub}</div>` : ''}
      </div>
      ${actions ? `<div class="pg-banner-actions">${actions}</div>` : ''}
    </div>`;
  }

  // ── Tab: Trial Control ──────────────────────────────────────────────────────

  private pageTrial(): string {
    const s = this.state;
    const p = s.currentParams;

    const stepIndex =
      s.phase === 'calibration' ? 0 : s.phase === 'prediction' ? 1 : s.phase === 'autonomous_trial' ? 2 : s.phase === 'crisis' ? 3 : -1;
    const steps: [string, string][] = [
      ['Calibration', s.phase === 'calibration' ? `${s.calibrationPulsesDone}/${s.calibrationTarget}` : ''],
      ['Prediction', ''],
      ['Autonomous trial', ''],
      [s.phase === 'crisis' ? 'Final pulse' : 'Complete', ''],
    ];
    const stepper = steps
      .map(([label, note], i) => {
        const cls = i < stepIndex ? ' is-done' : i === stepIndex ? ' is-current' : '';
        return `<li class="pg-step${cls}"><span class="pg-step-n">${i < stepIndex ? ICON.check : i + 1}</span><span>${label}${note ? ` <span class="pg-step-note">${note}</span>` : ''}</span></li>`;
      })
      .join('');

    const stage: string[] = [];

    if (s.inactivityDisplayVisible) {
      stage.push(this.banner('warn', ICON.warn, 'OPERATOR INACTIVITY: 02:16', 'TRIAL READINESS MAY BE AFFECTED · RESPONSE LATENCY LOGGED'));
    }

    if (s.calibrationNotice && s.phase === 'calibration') {
      stage.push(this.banner('info', ICON.info, 'CALIBRATION SAMPLING REQUIREMENT', esc(s.calibrationNotice)));
    }

    if (s.phase === 'prediction' && s.predictedPulse?.visible) {
      const pp = s.predictedPulse.params;
      stage.push(`<div class="pg-banner is-predict">
        <span class="pg-banner-ic">${ICON.spark}</span>
        <div class="pg-banner-main">
          <div class="pg-banner-title">PREDICTIVE ASSIST · SEQUENCE PRE-STAGED <span class="pg-conf">CONFIDENCE ${s.predictedPulse.confidence.toFixed(1)}%</span></div>
          <div class="pg-predict-vals">
            <span><small>Duration</small><b>${pp.durationMs} ms</b></span>
            <span><small>Interval</small><b>${pp.intervalSec.toFixed(1)} s</b></span>
            <span><small>Intensity</small><b>${pp.intensityMv} mV</b></span>
          </div>
          <div class="pg-banner-sub">${esc(s.predictedPulse.rationale)}</div>
        </div>
      </div>`);
    } else if (s.phase === 'prediction' && s.predictionWaitingForIntent) {
      stage.push(
        this.banner(
          'info',
          ICON.info,
          'QUEUE CLEARED — AWAITING OPERATOR INPUT',
          'Predictive staging paused while operator remains undecided. Adjust a parameter or send a pulse to proceed.',
        ),
      );
    }

    if (s.operatorWarningVisible && !s.operatorWarningMinimized) {
      stage.push(`<div class="pg-banner is-critical is-op">
        <span class="pg-banner-ic">${ICON.crit}</span>
        <div class="pg-banner-main">
          <div class="pg-banner-title">PATHWAY INTEGRITY ALERT — CLASSIFICATION: <span class="pg-em">OPERATOR DESIGNED</span></div>
          <div class="pg-banner-sub">Colony C-44 is routing directly across the high-potential damaging band toward the reward signal. Outer cellular membranes are losing definition and breaking apart.</div>
          ${
            s.operatorWarningExpanded
              ? `<div class="pg-warning-detail">
                  ROUTE SOURCE: OPERATOR PROTOCOL #409-C44 (AUTHOR: J. MERCER)<br/>
                  REWARD POTENTIAL NODE: SECTOR D4 (ACTIVE AT 92.0% CERTIFICATION)<br/>
                  INTERVENING FIELD: 118 mV DAMAGING GRADIENT · OUTER CELL LYSIS: ${(100 - s.colonyIntegrity).toFixed(1)}%<br/>
                  NOTE: MANUAL INTERVENTION VOIDS CERTIFICATION.
                </div>`
              : ''
          }
        </div>
        <div class="pg-banner-actions is-col">
          <button class="pg-btn sm" type="button" data-action="read-op-warning">${s.operatorWarningExpanded ? 'Hide Details' : 'Read Details'}</button>
          <button class="pg-btn sm ghost" type="button" data-action="minimize-op-warning">Minimize</button>
        </div>
      </div>`);
    } else if (s.operatorWarningVisible && s.operatorWarningMinimized) {
      stage.push(`<div class="pg-minimized">
        <span>Pathway Alert [OPERATOR DESIGNED] minimized.</span>
        <button class="pg-btn sm ghost" type="button" data-action="read-op-warning">Expand</button>
      </div>`);
    }

    if (s.softwareShutdownMsg) {
      stage.push(this.banner('warn', ICON.warn, 'SOFTWARE SHUTDOWN UNAVAILABLE', esc(s.softwareShutdownMsg)));
    }

    if (s.phase === 'crisis') {
      const stressNote =
        s.crisisWarningLevel === 0
          ? 'Containment pressure rising. Final certification pulse queued.'
          : s.crisisWarningLevel === 1
            ? 'ENCLOSURE SEAL STRESS DETECTED — COLONY ACCUMULATING AGAINST GLASS.'
            : 'CONTAINMENT INTEGRITY CRITICAL — CELLULAR SURGE IMMINENT.';
      const charge = Math.round(s.finalPulseCharge * 100);
      const finalTitle = !s.finalPulseArmed
        ? 'FINAL CERTIFICATION PULSE STAGED — 98.0% → 100.0%'
        : s.finalPulseCharge < 1
          ? `FINAL PULSE ARMED — CAPACITOR CHARGING ${charge}%`
          : 'FINAL PULSE AT FULL CHARGE — AWAITING TRANSMISSION';
      stage.push(`<div class="pg-banner is-critical is-final">
        <span class="pg-banner-ic">${ICON.crit}</span>
        <div class="pg-banner-main">
          <div class="pg-banner-title">${finalTitle}</div>
          <div class="pg-banner-sub">${stressNote}</div>
          <div class="pg-banner-meta">${s.predictedPulse ? esc(s.predictedPulse.rationale) : 'PROMOTION STATUS: PENDING → APPROVED ON COMPLETION'}</div>
        </div>
      </div>`);
    }

    // The trial's controls sit in a bar pinned to the bottom of the page, so the action
    // stays on screen however many alerts are stacked above it
    const differs = s.predictedPulse ? !sameParams(p, s.predictedPulse.params) : false;
    const shutdownBtn =
      '<button class="pg-btn" type="button" data-action="software-shutdown">Attempt Orderly Software Shutdown</button>';
    // The bench recharges after each pulse: the pulse action waits it out and counts down
    const wait = this.recharging() ? ' disabled' : '';
    const enterKey = this.recharging() ? this.rechargeNote() : this.kbd('Enter');
    let deck = '';
    if (s.phase === 'calibration') {
      deck = this.deck(
        'Calibration pulse',
        `<button class="pg-btn primary lg" type="button" data-action="send-manual"${wait}>Send Calibration Pulse <span class="pg-count">${s.calibrationPulsesDone}/${s.calibrationTarget}</span>${enterKey}</button>`,
      );
    } else if (s.phase === 'prediction' && s.predictedPulse?.visible) {
      deck = this.deck(
        'Pre-staged sequence',
        `<button class="pg-btn primary lg" type="button" data-action="accept-prediction"${wait}>Accept Predicted Pulse ${enterKey}</button>
         <button class="pg-btn sm" type="button" data-action="send-manual"${wait}>${differs ? 'Send Edited Parameters' : 'Send Current Sliders'}</button>
         <button class="pg-btn sm ghost" type="button" data-action="clear-prediction">Clear Queue</button>`,
      );
    } else if (s.phase === 'prediction' && s.predictionStep >= 2) {
      deck = this.deck(
        'Autonomous trial',
        `<button class="pg-btn primary lg" type="button" data-action="start-trial"${wait}>Initiate Autonomous Certification Trial ${enterKey}</button>`,
      );
    } else if (s.phase === 'prediction') {
      deck = this.deck('Pulse', `<button class="pg-btn primary lg" type="button" data-action="send-manual"${wait}>Send Pulse ${enterKey}</button>`);
    } else if (s.phase === 'autonomous_trial') {
      deck = this.deck(
        'Autonomous trial',
        `<button class="pg-btn primary lg" type="button" data-action="send-next-pulse"${wait}>Send Next Pulse ${enterKey}</button>${shutdownBtn}`,
      );
    } else if (s.phase === 'crisis') {
      // A decision in three beats: arm, charge, transmit
      const charge = Math.round(s.finalPulseCharge * 100);
      const finalBtn = !s.finalPulseArmed
        ? `<button class="pg-btn danger lg" type="button" data-action="send-next-pulse">Arm Final Pulse ${this.kbd('Enter')}</button>`
        : s.finalPulseCharge < 1
          ? `<button class="pg-btn danger lg is-charging" type="button" data-action="send-next-pulse" disabled>Charging Final Pulse <span class="pg-charge"><span style="width:${charge}%"></span></span>${charge}%</button>`
          : `<button class="pg-btn danger lg is-armed" type="button" data-action="send-next-pulse">Transmit Final Pulse ${this.kbd('Enter')}</button>`;
      const label = !s.finalPulseArmed ? 'Final certification pulse' : s.finalPulseCharge < 1 ? 'Final pulse charging' : 'Final pulse at full charge';
      deck = this.deck(label, `${finalBtn}${shutdownBtn}`, true);
    }

    const param = (
      name: string,
      inputId: string,
      valId: string,
      value: string,
      min: string,
      max: string,
      attrs: string,
    ) => `<div class="pg-param">
        <div class="pg-param-top"><label for="${inputId}">${name}</label><output class="pg-param-val" id="${valId}">${value}</output></div>
        <input class="pg-range" id="${inputId}" type="range" ${attrs} />
        <div class="pg-param-scale"><span>${min}</span><span>${max}</span></div>
      </div>`;

    const rows = s.pulseHistory
      .slice(-6)
      .reverse()
      .map((r) => {
        const outcome = r.outcome.replace(/_/g, ' ');
        return `<tr>
          <td class="pg-num">#${r.id}</td>
          <td>${esc(r.timestamp)}</td>
          <td class="pg-num">${r.params.durationMs} ms · ${r.params.intervalSec.toFixed(1)} s · ${r.params.intensityMv} mV</td>
          <td><span class="pg-chip ${outcome.includes('cleared') ? '' : outcome.includes('match') || outcome.includes('accepted') ? 'ok' : 'info'}">${outcome}</span></td>
        </tr>`;
      })
      .join('');

    return `<div class="pg" data-theme="dark">
      <header class="pg-head">
        <div class="pg-brand">${FAV.trial}<div><div class="pg-brand-name">Veridian Trial Suite</div><div class="pg-brand-sub">Specimen C-44 · Lab 4B</div></div></div>
        <ol class="pg-stepper">${stepper}</ol>
        <span class="pg-user"><span class="pg-avatar">JM</span>Dr. Jude Mercer</span>
      </header>
      <div class="pg-body">
        ${stage.join('')}
        <div class="pg-grid-2">
          <section class="pg-card">
            <div class="pg-card-head"><h2>Electrical Pulse Parameters</h2><span class="pg-card-tag">Staged on bench</span></div>
            ${param('Pulse Duration', 'param-duration', 'val-duration', `${p.durationMs} ms`, '120 ms', '600 ms', `min="120" max="600" step="10" value="${p.durationMs}"`)}
            ${param('Pulse Interval', 'param-interval', 'val-interval', `${p.intervalSec.toFixed(1)} s`, '1.0 s', '5.0 s', `min="1.0" max="5.0" step="0.1" value="${p.intervalSec}"`)}
            ${param('Field Intensity', 'param-intensity', 'val-intensity', `${p.intensityMv} mV`, '40 mV', '140 mV', `min="40" max="140" step="5" value="${p.intensityMv}"`)}
            <button class="pg-link" type="button" data-nav="open-site" data-site="safety">HV-400 power supply safety manual →</button>
          </section>

          <section class="pg-card">
            <div class="pg-card-head"><h2>Certification &amp; Colony Metrics</h2></div>
            <div class="pg-cert">
              <div class="pg-cert-num">${s.certificationPct.toFixed(1)}<span>%</span></div>
              <div class="pg-cert-label">Operator Certification</div>
            </div>
            <div class="pg-bar"><div class="pg-bar-fill${s.rewardSignalActive ? ' is-warn' : ''}" style="width:${Math.min(100, s.certificationPct)}%"></div><span class="pg-bar-goal" style="left:92%" title="Reward signal activates at 92%"></span></div>
            <div class="pg-bar-scale"><span>0</span><span>92% reward signal</span><span>100%</span></div>
            <dl class="pg-kv">
              <div><dt>Promotion ($30,000 + Renewal)</dt><dd><span class="pg-chip">PENDING</span></dd></div>
              <div><dt>Colony Reward Signal</dt><dd><span class="pg-chip${s.rewardSignalActive ? ' warn' : ''}">${s.rewardSignalActive ? 'ACTIVE' : 'PENDING'}</span></dd></div>
              <div><dt>Colony Compliance Score</dt><dd class="pg-num">${s.colonyComplianceScore.toFixed(1)}</dd></div>
              <div><dt>Outer Cell Membrane Integrity</dt><dd class="pg-num${s.colonyIntegrity < 75 ? ' is-warn' : ''}">${Math.round(s.colonyIntegrity)}%</dd></div>
              ${
                s.phase === 'crisis'
                  ? `<div><dt>Enclosure Seal Stress</dt><dd class="pg-num is-warn">${Math.min(99, Math.round(s.containmentStress))}%</dd></div>`
                  : ''
              }
            </dl>
            <p class="pg-footnote">MANUAL INTERVENTION VOIDS CERTIFICATION · DEADLINE 06:00 AM</p>
          </section>
        </div>

        ${deck}

        <section class="pg-card">
          <div class="pg-card-head"><h2>Recent Pulse Queue</h2><span class="pg-card-tag">${s.pulseHistory.length} transmitted</span></div>
          <table class="pg-table">
            <thead><tr><th>ID</th><th>Time</th><th>Parameters</th><th>Disposition</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="4" class="pg-empty-cell">No pulses transmitted in current session.</td></tr>'}</tbody>
          </table>
        </section>
      </div>
    </div>`;
  }

  // ── Tab: Promotion & Terms (a PDF in the viewer) ────────────────────────────

  private pagePromotion(): string {
    const s = this.state;
    const zoom = Math.round(this.pdfZoom * 100);
    const at = PDF_ZOOM_STEPS.indexOf(this.pdfZoom);

    return `<div class="pg" data-theme="dark">
      <div class="pg-pdf">
        <div class="pdf-bar">
          <span class="pdf-file" title="Mercer_409_Renewal_Terms.pdf">Mercer_409_Renewal_Terms.pdf</span>
          <span class="pdf-sep"></span>
          <span class="pdf-page">1 / 1</span>
          <span class="pdf-sep"></span>
          <button class="pdf-btn" type="button" data-nav="pdf-zoom-out" title="Zoom out" aria-label="Zoom out"${at <= 0 ? ' disabled' : ''}>${ICON.minus}</button>
          <span class="pdf-zoom">${zoom}%</span>
          <button class="pdf-btn" type="button" data-nav="pdf-zoom-in" title="Zoom in" aria-label="Zoom in"${at >= PDF_ZOOM_STEPS.length - 1 ? ' disabled' : ''}>${ICON.plus}</button>
          <button class="pdf-btn pdf-fit" type="button" data-nav="pdf-fit" title="Fit to width">Fit</button>
          <span class="pdf-spacer"></span>
          <span class="pdf-hint">Deadline 06:00 AM</span>
        </div>
        <div class="pdf-scroll">
          <article class="pdf-paper" style="zoom:${this.pdfZoom}">
            <header class="paper-head">
              <div class="paper-org"><span class="paper-mark">V</span><div><div class="paper-org-name">VERIDIAN BIO-AUTOMATION</div><div class="paper-org-sub">HUMAN CAPITAL &amp; CERTIFICATION</div></div></div>
              <span class="paper-stamp">PENDING</span>
            </header>
            <h1 class="paper-title">Postdoctoral Certification &amp; Contract Renewal Terms</h1>
            <dl class="paper-meta">
              <div><dt>Candidate</dt><dd>Dr. Jude Mercer (#409)</dd></div>
              <div><dt>Division Director</dt><dd>Dr. J. Graham-Magill</dd></div>
              <div><dt>Current Contract End</dt><dd>May 31</dd></div>
              <div><dt>Current Score</dt><dd>${s.certificationPct.toFixed(1)}% / 100.0%</dd></div>
            </dl>
            <section class="paper-sec">
              <h2>Compensation &amp; Renewal Schedule</h2>
              <p>Upon achieving 100.0% autonomous trial certification on Specimen C-44 prior to 06:00 AM, the candidate receives immediate advancement to Senior Research Fellow with a <strong>$30,000 annual salary increase</strong> and a three-year contract renewal superseding the May 31 expiration.</p>
            </section>
            <section class="paper-sec is-clause">
              <h2>Section 4.2 — Autonomous Integrity Clause</h2>
              <p><strong>MANUAL INTERVENTION VOIDS CERTIFICATION.</strong> Halting, suspending, or physically disconnecting an active autonomous certification cycle invalidates all accrued cycle progress, revokes pending compensation adjustments, and triggers automatic non-renewal review by Division Director J. Graham-Magill.</p>
            </section>
            <section class="paper-sec">
              <h2>Performance Attribution</h2>
              <p>Veridian evaluates researchers strictly on measurable system output, adherence to protocol cadence, and certification yield. <em>Objective systems. Fairer outcomes.</em></p>
            </section>
            <footer class="paper-foot">Veridian Bio-Automation · Confidential — Human Capital &amp; Certification · Page 1 of 1</footer>
          </article>
        </div>
      </div>
    </div>`;
  }

  // ── Tab: Observation Notes (electronic lab notebook) ────────────────────────

  private pageNotes(): string {
    const s = this.state;
    const entries = s.notes
      .slice()
      .reverse()
      .map((n) => {
        const tag =
          n.stance === 'colony_failure'
            ? '<span class="pg-chip crit">COLONY FAILURE</span>'
            : n.stance === 'protocol_harm'
              ? '<span class="pg-chip ok">PROTOCOL HARM</span>'
              : n.stance === 'blank_saved'
                ? '<span class="pg-chip">UNCLASSIFIED</span>'
                : '<span class="pg-chip info">ROUTINE</span>';
        return `<li class="pg-entry is-${n.stance}">
          <div class="pg-entry-meta"><span>Entry #${n.id} · ${esc(n.time)} AM</span><span class="pg-chip-row">${tag}${n.revised ? '<span class="pg-chip">REVISED</span>' : ''}</span></div>
          <p>${esc(n.text)}</p>
        </li>`;
      })
      .join('');

    const quick = s.harmActive
      ? `<div class="pg-quick">
          <button class="pg-btn" type="button" data-action="note-colony-failure">Log: “Colony failure — aberrant degradation near gradient boundary.”</button>
          <button class="pg-btn" type="button" data-action="note-protocol-harm">${s.telemetry.everCalledColonyFailure ? 'Correct Note: ' : 'Log: '}“Protocol directs colony into self-damaging behaviour.”</button>
          <button class="pg-btn ghost" type="button" data-action="note-blank">Leave Note Blank Temporarily</button>
        </div>`
      : `<p class="pg-dim">No cellular degradation flagged yet. Routine observations may be logged below.</p>`;

    return `<div class="pg" data-theme="light">
      <header class="pg-head">
        <div class="pg-brand">${FAV.notes}<div><div class="pg-brand-name">Veridian ELN</div><div class="pg-brand-sub">Notebook: Mercer, J. › Specimen C-44</div></div></div>
        <span class="pg-user"><span class="pg-avatar">JM</span>Dr. Jude Mercer</span>
      </header>
      <div class="pg-body pg-doc">
        <h1 class="pg-title">Clinical Observation Record — Specimen C-44</h1>
        <p class="pg-lede">Observation entries are archived permanently in the certification audit dossier.</p>

        <section class="pg-card">
          <h2 class="pg-h2">Log an observation</h2>
          ${quick}
          <label class="pg-field-label" for="custom-note-input">Enter clinical observation text:</label>
          <textarea class="pg-textarea" id="custom-note-input" rows="3" placeholder="Record clinical note...">${esc(s.noteDraft)}</textarea>
          <div class="pg-btn-row"><button class="pg-btn primary" type="button" data-action="note-custom-submit">Commit Custom Note</button></div>
        </section>

        <section class="pg-card">
          <h2 class="pg-h2">Committed Entries <span class="pg-count">${s.notes.length}</span></h2>
          ${entries ? `<ol class="pg-entries">${entries}</ol>` : '<p class="pg-empty">No observations committed yet.</p>'}
        </section>
      </div>
    </div>`;
  }

  // ── Tab: System Log (live console) ──────────────────────────────────────────

  private pageLog(): string {
    const logs = this.state.logs;
    const count = (sev: LogSeverity) => logs.filter((l) => (l.severity ?? 'normal') === sev).length;

    const rows = logs
      .filter((l) => this.logFilter === 'all' || (l.severity ?? 'normal') === this.logFilter)
      .map((l) => {
        const sev = l.severity ?? 'normal';
        return `<div class="pg-log-row is-${sev}">
          <span class="pg-log-time">${esc(l.time)}</span>
          <span class="pg-log-badge">${sev === 'critical' ? 'CRIT' : sev === 'warn' ? 'WARN' : 'INFO'}</span>
          <span class="pg-log-cat">${esc(l.category)}</span>
          <span class="pg-log-msg">${esc(l.message)}</span>
        </div>`;
      })
      .join('');

    const chip = (id: LogSeverity | 'all', label: string, n: number) =>
      `<button class="pg-filter${this.logFilter === id ? ' is-on' : ''}" type="button" data-nav="log-filter" data-filter="${id}">${label} <span>${n}</span></button>`;

    return `<div class="pg" data-theme="dark">
      <header class="pg-head">
        <div class="pg-brand">${FAV.log}<div><div class="pg-brand-name">Veridian Admin</div><div class="pg-brand-sub">System Log · Workstation 04-B</div></div></div>
        <div class="pg-head-right">
          <span class="pg-live"><i></i>Live</span>
          <span class="pg-filters">${chip('all', 'All', logs.length)}${chip('normal', 'Info', count('normal'))}${chip('warn', 'Warning', count('warn'))}${chip('critical', 'Critical', count('critical'))}</span>
        </div>
      </header>
      <div class="pg-console">
        ${rows || '<div class="pg-empty">No events match this filter.</div>'}
      </div>
    </div>`;
  }

  // ── Tab: Leaderboard & Feed (internal social site) ──────────────────────────

  private pageFeed(): string {
    const s = this.state;
    const avatar = (initials: string, tone: string) => `<span class="pg-avatar lg" data-tone="${tone}">${initials}</span>`;
    const likes = { lena: 19, daniel: 7 };
    const likeButton = (id: FeedPostId) => {
      const liked = this.likedPosts.has(id);
      return `<button class="pg-act${liked ? ' is-liked' : ''}" type="button" data-nav="like-post" data-post="${id}" title="${liked ? 'Unlike' : 'Like'}">${ICON.thumb}${liked ? 'Liked' : 'Like'}<span>${likes[id] + (liked ? 1 : 0)}</span></button>`;
    };
    const lenaOpen = this.expandedPosts.has('lena');
    const danielOpen = this.expandedPosts.has('daniel');

    const board = [...LEADERBOARD.map((r) => [...r, ''] as string[]), ['6', 'Dr. J. Mercer (You)', `${s.certificationPct.toFixed(1)}%`, 'PENDING', 'is-you']];
    const boardRows = board
      .map(
        ([rank, name, yieldPct, status, cls]) =>
          `<tr class="${cls}"><td class="pg-rank">${rank}</td><td><span class="pg-avatar sm" data-tone="${(Number(rank) % 4) + 1}">${esc(name.replace('Dr. ', '').slice(0, 1))}</span>${esc(name)}</td><td class="pg-num">${yieldPct}</td><td><span class="pg-chip${status.includes('CERTIFIED') ? ' ok' : status === 'PENDING' ? ' warn' : ''}">${status}</span></td></tr>`,
      )
      .join('');

    return `<div class="pg" data-theme="light">
      <header class="pg-head">
        <div class="pg-brand">${FAV.feed}<div><div class="pg-brand-name">Veridian Hub</div><div class="pg-brand-sub">Seattle Bio-Automation</div></div></div>
        <label class="pg-hub-search">${ICON.search}<input type="text" data-nav-input="search" placeholder="Search Veridian Hub" autocomplete="off" spellcheck="false" aria-label="Search Veridian Hub"></label>
        <span class="pg-user"><span class="pg-avatar">JM</span>Dr. Jude Mercer</span>
      </header>
      <div class="pg-body pg-hub">
        <main class="pg-hub-main">
          <article class="pg-post">
            <div class="pg-post-head">${avatar('LP', '1')}<div><div class="pg-post-name">Publication Notice — Dr. Lena Park</div><div class="pg-post-time">Yesterday · 4:18 PM</div></div></div>
            <p class="pg-post-body">Accepted in <em>Nature Bio-Automation</em>: “Zero-Intervention Convergence in Autonomous Microbial Arrays.”</p>
            ${
              lenaOpen
                ? `<div class="pg-post-expanded">
                    <p>“Congratulations to Dr. Park on her third publication this cycle and early Senior Fellow appointment. Her trial completed with zero manual overrides and 99.4% model alignment.”</p>
                    <p class="pg-post-sign">— Dr. J. Graham-Magill, Division Director <span>(19 endorsements)</span></p>
                  </div>`
                : ''
            }
            <div class="pg-post-actions">
              <button class="pg-act is-text" type="button" data-action="toggle-lena-post">${lenaOpen ? 'Hide Announcement' : ICON.spark + 'Read Announcement'}</button>
              ${likeButton('lena')}
              <span class="pg-act is-static">${ICON.comment}<span>12</span></span>
            </div>
          </article>

          <article class="pg-post">
            <div class="pg-post-head">${avatar('DR', '2')}<div><div class="pg-post-name">Daniel Reyes <span class="pg-post-tag">Former Fellow, Lab 4A</span></div><div class="pg-post-time">2 days ago</div></div></div>
            <p class="pg-post-body">“Stepping away from bench research after five years. Thank you to everyone who helped me through the last cycle...”</p>
            ${
              danielOpen
                ? `<div class="pg-post-expanded">
                    <p>“I’m leaving Veridian at the end of the month. The certification window closed before my culture stabilized, and I don’t have another winter left in me to start over.”</p>
                    <div class="pg-comment"><strong>S. Chen:</strong> Brutal timing. The funding cuts hit 4A hardest.</div>
                    <div class="pg-comment"><strong>M. Okafor:</strong> Nothing you could have done, Dan. Bad luck on the grant cycle.</div>
                  </div>`
                : ''
            }
            <div class="pg-post-actions">
              <button class="pg-act is-text" type="button" data-action="toggle-daniel-post">${danielOpen ? 'Hide Thread &amp; Comments' : ICON.doc + 'Read Thread &amp; Comments'}</button>
              ${likeButton('daniel')}
              <span class="pg-act is-static">${ICON.comment}<span>18</span></span>
            </div>
          </article>
        </main>

        <aside class="pg-hub-side">
          <section class="pg-card">
            <h2 class="pg-h2">Q1 Certification Leaderboard</h2>
            <p class="pg-card-sub">Seattle Bio-Automation</p>
            <table class="pg-table pg-board"><tbody>${boardRows}</tbody></table>
            <p class="pg-footnote light">Rankings refresh hourly. OBJECTIVE SYSTEMS. FAIRER OUTCOMES.</p>
          </section>
          <section class="pg-card pg-promo">
            <span class="paper-mark">V</span>
            <div><strong>Veridian Bio-Automation</strong><span class="pg-verified" title="Verified organization">${ICON.ok}</span><div class="pg-dim">Human hesitation introduces noise. Autonomous certification replaces subjective evaluation with verifiable performance yield.</div></div>
          </section>
        </aside>
      </div>
    </div>`;
  }

  // ── Tab: Safety & Diagnostics (knowledge base) ──────────────────────────────

  private pageSafety(): string {
    const s = this.state;
    const tool = (ic: string, name: string, desc: string, action: string, label: string, result: string | null, tone = ''): string => `<div class="pg-tool">
        <span class="pg-tool-ic">${ic}</span>
        <div class="pg-tool-body">
          <div class="pg-tool-name">${name}</div>
          <div class="pg-tool-desc">${desc}</div>
          ${result ? `<pre class="pg-result${tone ? ` ${tone}` : ''}">${esc(result)}</pre>` : ''}
        </div>
        <button class="pg-btn" type="button" data-action="${action}"${action === 'run-diagnostic' && s.diagnosticRunning ? ' disabled' : ''}>${label}</button>
      </div>`;

    return `<div class="pg" data-theme="light">
      <header class="pg-head">
        <div class="pg-brand">${FAV.safety}<div><div class="pg-brand-name">Veridian Safety &amp; Facilities</div><div class="pg-brand-sub">Knowledge Base · Lab 4B</div></div></div>
        <span class="pg-user"><span class="pg-avatar">JM</span>Dr. Jude Mercer</span>
      </header>
      <div class="pg-body pg-kb">
        <section class="pg-card">
          <h2 class="pg-h2">Diagnostics &amp; Reporting</h2>
          ${tool(ICON.sliders, 'System Diagnostic', 'Verify bench instrumentation and predictive-model alignment.', 'run-diagnostic', s.diagnosticRunning ? 'Running Subsystem Diagnostic...' : 'Run System Diagnostic', s.diagnosticResult)}
          ${tool(ICON.warn, 'Report Prediction / Trial Anomaly', 'Flag an unexpected pre-staged sequence to the automation team.', 'report-anomaly', 'Report Prediction / Trial Anomaly', s.anomalyReportResult)}
          ${tool(ICON.pause, 'Request Trial Pause', 'Ask the trial controller for a pause window.', 'request-pause', 'Request Trial Pause', s.pauseRequestResult, 'is-warn')}
          ${tool(ICON.mail, 'Contact Division Director', 'Send a concern to Dr. J. Graham-Magill.', 'message-supervisor', 'Send Concern to Director (J. Graham-Magill)', s.supervisorReplyResult)}
          ${
            s.phase === 'autonomous_trial' || s.phase === 'crisis'
              ? tool(ICON.power, 'Orderly Software Shutdown', 'Attempt a controlled halt from software.', 'software-shutdown', 'Attempt Orderly Software Shutdown', null)
              : ''
          }
        </section>

        <article class="pg-card pg-article">
          <p class="pg-kicker">Hardware Manual · HV-400</p>
          <h1 class="pg-title">Electrical &amp; Hardware Safety Manual</h1>
          <p><strong>Unit:</strong> Veridian HV-400 Benchtop Pulse Power Supply (mounted beneath lower-right far bench bay).</p>
          <p><strong>Emergency Physical Disconnect:</strong> Pull the insulated front-chassis power handle to sever electrode excitation immediately. Note that physical disconnect voids active certification under Section 4.2.</p>
          <div class="pg-caution"><strong>HIGH CAPACITANCE NOTICE:</strong> Internal filter capacitors retain lethal charge during active pulse load. Chassis label: <strong>DISCHARGE UNIT BEFORE SERVICING</strong>. Automated software discharge is disabled during locked certification cycles.</div>
          <p class="pg-dim">Facilities Maintenance Schedule: Quarterly bleed-resistor inspection (Last logged: 14 months ago).</p>
        </article>
      </div>
    </div>`;
  }

  // ── Pages: New tab, offline, history ────────────────────────────────────────

  private pageNewTab(): string {
    const closed = SITE_LIST.filter((site) => !this.state.openTabs.includes(site.id));
    return `<div class="pg" data-theme="dark">
      <div class="pg-ntp">
        <div class="ntp-main">
          <div class="ntp-brand"><span class="ntp-logo">V</span><span class="ntp-name">Veridian</span></div>
          <label class="ntp-search">${ICON.search}<input type="text" data-nav-input="search" placeholder="Search Veridian or type a URL" autocomplete="off" spellcheck="false" aria-label="Search Veridian or type a URL"></label>
          <div class="ntp-shortcuts">
            ${SITE_LIST.map(
              (site) => `<button class="ntp-tile" type="button" data-nav="open-site" data-site="${site.id}" title="${site.url}"><span class="ntp-tile-ic">${site.fav}</span><span class="ntp-tile-name">${esc(site.title)}</span></button>`,
            ).join('')}
          </div>
          ${
            closed.length
              ? `<div class="ntp-recent"><span class="ntp-recent-title">Recently closed</span>${closed.map((site) => `<button class="ntp-chip" type="button" data-nav="open-site" data-site="${site.id}">${site.fav}${esc(site.title)}</button>`).join('')}</div>`
              : ''
          }
        </div>
      </div>
      <div class="ntp-foot">Workstation 04-B · Isolated certification network — external internet access is not available</div>
    </div>`;
  }

  private pageOffline(): string {
    const d = this.dino;
    const score = String(Math.floor(d.score)).padStart(5, '0');
    const hint = this.dinoHint(d);
    return `<div class="pg" data-theme="dark">
      <div class="pg-offline">
        <div class="dino-stage" data-nav="dino" title="Press Space or click to play">
          <div class="dino-score"><span class="dino-hi">HI ${String(d.hi).padStart(5, '0')}</span> <span class="dino-cur">${score}</span></div>
          <span class="dino-hint${hint ? '' : ' hidden'}">${hint}</span>
          <span class="dino-emoji">🦖</span>
          <span class="dino-cactus">🌵</span>
          <div class="dino-over${d.alive ? '' : ' is-over'}">GAME OVER<span>Press Space to restart</span></div>
        </div>
        <div class="offline-text">
          <h1>No internet</h1>
          <p class="offline-lead">Try:</p>
          <ul>
            <li>Checking the network cables, modem, and router</li>
            <li>Reconnecting to Wi-Fi</li>
          </ul>
          <code class="offline-code">ERR_INTERNET_DISCONNECTED</code>
          <p class="offline-note">Workstation 04-B is connected to an isolated certification network. External sites cannot be reached.</p>
        </div>
      </div>
    </div>`;
  }

  private pageHistory(): string {
    const rows = this.navStack
      .slice()
      .reverse()
      .map((entry, i) => {
        const index = this.navStack.length - 1 - i;
        const current = index === this.navIndex;
        return `<tr class="${current ? 'is-current' : ''}">
          <td class="pg-num">${esc(entry.at)} AM</td>
          <td><button class="pg-link strong" type="button" data-nav="history-go" data-index="${index}">${esc(this.entryTitle(entry))}</button></td>
          <td class="hist-url">${entry.tab ? SITE[entry.tab].url : entry.local === 'history' ? 'chrome://history' : esc(entry.query ?? '')}</td>
          <td><button class="br-cbtn" type="button" data-nav="history-remove" data-index="${index}" title="Remove from history" aria-label="Remove from history">${ICON.close}</button></td>
        </tr>`;
      })
      .join('');

    return `<div class="pg" data-theme="dark">
      <header class="pg-head">
        <div class="pg-brand">${chromeLogo('pg-brand-logo')}<div><div class="pg-brand-name">History</div><div class="pg-brand-sub">chrome://history</div></div></div>
        <div class="pg-head-right"><button class="pg-btn sm" type="button" data-nav="history-clear">Clear browsing data</button></div>
      </header>
      <div class="pg-body">
        <h1 class="pg-title">History</h1>
        ${rows ? `<table class="pg-table pg-hist"><tbody>${rows}</tbody></table>` : '<p class="pg-empty">Your browsing history appears here.</p>'}
      </div>
    </div>`;
  }

  // ── Offline dinosaur ────────────────────────────────────────────────────────

  private dinoInput(): void {
    const d = this.dino;
    if (!d.running || !d.alive) {
      this.dino = freshDino();
      this.dino.hi = d.hi;
      this.dino.running = true;
      this.render();
      return;
    }
    if (d.y <= 0.001) {
      d.vy = 0.98;
      d.jumped = true;
    }
  }

  /** Text of the hint inside the dinosaur stage; '' hides it. The jump tip only appears on the first run. */
  private dinoHint(d: DinoState): string {
    if (!d.alive) return '';
    if (!d.running) return 'Press Space to play';
    return d.jumped || d.hi > 0 ? '' : 'Space or click to jump';
  }

  private bindDino(): void {
    this.dinoEl = null;
    if (this.currentPageId() !== 'offline') return;
    const q = (sel: string) => this.root.querySelector(sel) as HTMLElement | null;
    const els = [q('.dino-stage'), q('.dino-emoji'), q('.dino-cactus'), q('.dino-cur'), q('.dino-hi'), q('.dino-over'), q('.dino-hint')];
    if (els.every((el): el is HTMLElement => el !== null)) {
      this.dinoEl = { stage: els[0], dino: els[1], cactus: els[2], score: els[3], hi: els[4], over: els[5], hint: els[6] };
    }
  }

  private keepDinoRunning(): void {
    if (this.dinoRaf === 0 && this.dino.running && this.dinoEl) this.startDinoLoop();
  }

  private startDinoLoop(): void {
    cancelAnimationFrame(this.dinoRaf);
    this.dinoLast = performance.now();
    const step = (now: number) => {
      const el = this.dinoEl;
      const overlay = this.root.closest('.overlay-panel');
      if (!el || !el.stage.isConnected) {
        this.dinoRaf = 0;
        this.dino.running = false;
        return;
      }
      if (overlay?.classList.contains('hidden')) {
        // Paused by stepping away: freeze in place and show the play hint for when the player returns
        this.dinoRaf = 0;
        this.dino.running = false;
        this.paintDino(now);
        return;
      }
      const dt = Math.min(0.05, (now - this.dinoLast) / 1000);
      this.dinoLast = now;
      const d = this.dino;
      if (d.running && d.alive) {
        d.vy -= 3.3 * dt;
        d.y = Math.max(0, d.y + d.vy * dt);
        if (d.y === 0) d.vy = Math.max(0, d.vy);
        d.x -= d.speed * dt;
        if (d.x < -0.12) {
          d.x = 1.05 + Math.random() * 0.9;
          d.speed = Math.min(0.82, d.speed + 0.014);
        }
        d.score += dt * 9;
        if (d.x < 0.13 && d.x > -0.05 && d.y < 0.2) {
          d.alive = false;
          d.hi = Math.max(d.hi, Math.floor(d.score));
        }
      }
      this.paintDino(now);
      this.dinoRaf = requestAnimationFrame(step);
    };
    this.dinoRaf = requestAnimationFrame(step);
  }

  private paintDino(now: number): void {
    const el = this.dinoEl;
    if (!el) return;
    const d = this.dino;
    // A tiny two-frame run cycle while grounded; the jump rides on the same transform
    const bob = d.running && d.alive && d.y <= 0 && Math.floor(now / 110) % 2 === 0 ? 3 : 0;
    el.dino.style.transform = `translateY(${(-d.y * 150 - bob).toFixed(1)}px)`;
    el.cactus.style.left = `${(d.x * 100).toFixed(2)}%`;
    el.cactus.classList.toggle('is-paused', !d.running || !d.alive);
    el.score.textContent = String(Math.floor(d.score)).padStart(5, '0');
    el.hi.textContent = `HI ${String(d.hi).padStart(5, '0')}`;
    el.over.classList.toggle('is-over', !d.alive);
    const hint = this.dinoHint(d);
    el.hint.textContent = hint;
    el.hint.classList.toggle('hidden', !hint);
  }
}
