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

export class GameState {
  phase: GamePhase = 'title';
  paused = false;
  focus: FocusMode = 'room';

  // Simulated lab clock starts at 03:12:00
  labMinutesElapsed = 0;
  sessionElapsedSec = 0;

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
}
