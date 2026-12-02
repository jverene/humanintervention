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

const DEFAULT_PARAMS: PulseParams = { durationMs: 240, intervalSec: 2.4, intensityMv: 75 };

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

  // Pulse parameters currently staged on the sliders (always the player's own values)
  currentParams: PulseParams = { ...DEFAULT_PARAMS };
  pulseHistory: PulseRecord[] = [];
  nextPulseId = 1;

  // Logs, notes, phone messages
  logs: LogEntry[] = [];
  private nextLogId = 1;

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
}
