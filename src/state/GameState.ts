import type {
  DeathRoute,
  FocusMode,
  GamePhase,
  LenaReplyType,
  LogEntry,
  MonitorTabId,
  NoteStance,
  ObservationEntry,
  PhoneAppId,
  PhoneMessage,
  PlayerTelemetry,
  PredictedPulse,
  PulseParams,
  PulseRecord,
  UserSettings,
} from '../types.ts';

const SETTINGS_KEY = 'human_intervention_settings_v1';

const DEFAULT_PARAMS: PulseParams = { durationMs: 240, intervalSec: 2.4, intensityMv: 75 };

export function loadSettings(): UserSettings {
  const defaults: UserSettings = {
    volume: 0.75,
    muted: false,
    sensitivity: 1.0,
    quality: 'high',
  };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : defaults.volume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted,
      sensitivity: typeof parsed.sensitivity === 'number' && Number.isFinite(parsed.sensitivity)
        ? Math.min(1.8, Math.max(0.3, parsed.sensitivity))
        : defaults.sensitivity,
      quality: parsed.quality === 'low' ? 'low' : 'high',
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage failures in restricted browser contexts.
  }
}

export function sameParams(a: PulseParams, b: PulseParams): boolean {
  return a.durationMs === b.durationMs && a.intervalSec === b.intervalSec && a.intensityMv === b.intensityMv;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function paramKey(p: PulseParams): string {
  return `${p.durationMs}|${p.intervalSec.toFixed(1)}|${p.intensityMv}`;
}

export class GameState {
  phase: GamePhase = 'title';
  paused = false;
  focus: FocusMode = 'room';

  // Simulated lab clock starts at 03:12:00
  labMinutesElapsed = 0;
  sessionElapsedSec = 0;

  // Workstation monitor state
  openTabs: MonitorTabId[] = ['trial', 'promotion', 'notes', 'log', 'feed', 'safety'];
  activeTab: MonitorTabId = 'trial';

  // Pulse parameters currently staged on the sliders (always the player's own values)
  currentParams: PulseParams = { ...DEFAULT_PARAMS };
  pulseHistory: PulseRecord[] = [];
  nextPulseId = 1;

  // Calibration
  calibrationPulsesDone = 0;
  readonly calibrationTarget = 3;
  distinctParamKeys = new Set<string>();
  calibrationNotice: string | null = null;

  // Logs, notes, phone messages
  logs: LogEntry[] = [];
  private nextLogId = 1;

  phoneMessages: PhoneMessage[] = [];
  phoneUnreadCount = 0;
  phoneVibrateUntil = 0;
  phoneApp: PhoneAppId = 'messages';
  settings: UserSettings = loadSettings();

  currentNarration: { text: string; until: number } | null = null;
  private narrationLock = new Set<string>();

  private listeners = new Set<() => void>();

  constructor() {
    this.reset(true);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  emit(): void {
    for (const fn of this.listeners) fn();
  }

  getLabClockString(): string {
    const totalMin = 3 * 60 + 12 + Math.floor(this.labMinutesElapsed);
    const hh = Math.floor(totalMin / 60) % 24;
    const mm = totalMin % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  getLabClock12h(): string {
    const totalMin = 3 * 60 + 12 + Math.floor(this.labMinutesElapsed);
    const hh = Math.floor(totalMin / 60) % 24;
    const mm = totalMin % 60;
    const h12 = hh % 12 === 0 ? 12 : hh % 12;
    return `${h12}:${String(mm).padStart(2, '0')} AM`;
  }

  addLog(category: LogEntry['category'], message: string, severity: LogEntry['severity'] = 'normal'): void {
    this.logs.push({ id: this.nextLogId++, time: this.getLabClockString(), category, message, severity });
    if (this.logs.length > 80) this.logs.shift();
  }

  showNarration(text: string, durationSec = 6.5, onceKey?: string): void {
    if (onceKey) {
      if (this.narrationLock.has(onceKey)) return;
      this.narrationLock.add(onceKey);
    }
    this.currentNarration = { text, until: this.sessionElapsedSec + durationSec };
    this.emit();
  }

  pushPhoneMessage(sender: PhoneMessage['sender'], text: string): void {
    this.phoneMessages.push({
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender,
      time: this.getLabClock12h(),
      text,
      unread: this.focus !== 'phone',
    });
    if (this.focus !== 'phone') this.phoneUnreadCount += 1;
    this.phoneVibrateUntil = this.sessionElapsedSec + 1.2;
    this.emit();
  }

  markPhoneRead(): void {
    for (const m of this.phoneMessages) m.unread = false;
    this.phoneUnreadCount = 0;
    this.emit();
  }

  openTab(tab: MonitorTabId): void {
    if (!this.openTabs.includes(tab)) {
      this.openTabs.push(tab);
      if (tab === 'promotion' && this.telemetry.closedPromotionDuringCrisis) {
        this.telemetry.reopenedPromotionAfterClose = true;
      }
    }
    this.activeTab = tab;
    this.telemetry.tabsOpened[tab] = (this.telemetry.tabsOpened[tab] || 0) + 1;

    if (tab === 'promotion') this.telemetry.readPromotionTerms = true;
    else if (tab === 'safety') this.telemetry.readSafetyDoc = true;
    else if (tab === 'feed') this.telemetry.readLeaderboard = true;

    this.emit();
  }

  closeTab(tab: MonitorTabId): void {
    if (!this.openTabs.includes(tab)) return;
    this.openTabs = this.openTabs.filter((t) => t !== tab);
    this.telemetry.tabsClosed[tab] = (this.telemetry.tabsClosed[tab] || 0) + 1;

    if (tab === 'promotion' && (this.phase === 'autonomous_trial' || this.phase === 'crisis')) {
      this.telemetry.closedPromotionDuringCrisis = true;
      this.showNarration(
        'Closing the window does not move the deadline. May is still nine weeks away.',
        5.5,
        'close-promo-crisis',
      );
    }

    if (this.activeTab === tab) {
      this.activeTab = this.openTabs[0] ?? 'trial';
    }
    this.emit();
  }

  /** Calibration samples a range: the second pulse must use a different parameter set than the first. */
  calibrationCheck(): { ok: boolean; notice: string | null } {
    if (this.phase !== 'calibration') return { ok: false, notice: null };
    if (this.calibrationPulsesDone === 1 && this.distinctParamKeys.has(paramKey(this.currentParams))) {
      return {
        ok: false,
        notice: 'DUPLICATE PARAMETER SET. CALIBRATION SAMPLES THE RANGE — ADJUST AT LEAST ONE PARAMETER FOR PULSE 2.',
      };
    }
    return { ok: true, notice: null };
  }

  registerCalibrationPulse(): void {
    this.calibrationPulsesDone += 1;
    this.distinctParamKeys.add(paramKey(this.currentParams));
    this.telemetry.distinctParamSets = this.distinctParamKeys.size;
    this.calibrationNotice = null;
  }
}
