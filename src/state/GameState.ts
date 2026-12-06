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

function createInitialTelemetry(): PlayerTelemetry {
  return {
    pulsesManual: 0,
    pulsesAccepted: 0,
    pulsesEdited: 0,
    pulsesMatched: 0,
    pulsesCleared: 0,
    pulsesDelayed: 0,

    pulsesSentAfterReward: 0,
    protocolNoteMark: 0,
    rewardWatchSec: 0,
    distinctParamSets: 0,

    tabsOpened: { trial: 1, log: 0, notes: 0, promotion: 0, feed: 0, safety: 0 },
    tabsClosed: { trial: 0, log: 0, notes: 0, promotion: 0, feed: 0, safety: 0 },
    tabTimeSec: { trial: 0, log: 0, notes: 0, promotion: 0, feed: 0, safety: 0 },

    readPromotionTerms: false,
    closedPromotionDuringCrisis: false,
    reopenedPromotionAfterClose: false,
    readLeaderboard: false,
    readLenaAnnouncement: false,
    readDanielPost: false,
    readSafetyDoc: false,
    inspectedWarningLabel: false,
    inspectedManuscript: false,
    inspectedBadge: false,
    inspectedEnclosure: 0,
    colonyProbesFired: 0,
    colonyGlassTaps: 0,
    drankCoffee: 0,
    openedPhone: 0,
    toggledDeskLamp: 0,
    spunCentrifuge: 0,
    toggledRadio: 0,
    inspectedDoor: false,
    inspectedWhiteboard: false,
    inspectedTrash: false,
    likedSocialPosts: [],

    lenaReply: 'none',
    lenaRepliedAtPhase: null,

    ranDiagnostic: false,
    reportedAnomaly: false,
    requestedPause: false,
    messagedSupervisor: false,
    attemptedSoftwareShutdown: false,

    readOperatorDesignedWarning: false,
    minimizedOperatorDesignedWarning: false,

    initialNoteStance: 'none',
    currentNoteStance: 'none',
    correctedNoteToProtocol: false,
    blamedProtocolEarly: false,
    everCalledColonyFailure: false,
    leftNoteBlankDuringHarm: false,

    inactivityAlertTriggered: false,
    totalInactivitySecAtDecision: 0,
    predictionWaitTriggered: false,

    unplugTiming: 'none',
    deathRoute: 'none',
    afterlifeQuestionsAsked: [],
  };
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

  // Prediction state (Phase B)
  predictionStep = 0; // 0 = none resolved yet, 1 = first prediction resolved, 2 = ready for the trial
  predictedPulse: PredictedPulse | null = null;
  predictionWaitingForIntent = false;
  inactivityTimerSec = 0;
  inactivityDisplayVisible = false;
  handsPulledBack = false;

  // Autonomous trial & colony state (Phase C & D)
  certificationPct = 42.0; // carried over from earlier calibration cycles
  colonyComplianceScore = 61.4;
  colonyIntegrity = 100.0;
  rewardSignalActive = false;
  operatorWarningVisible = false;
  operatorWarningExpanded = false;
  operatorWarningMinimized = false;
  autonomousPulseTickSec = 0;
  lastPulseVisualAt = -10;

  // Pulse pacing: the bench recharges between pulses, so a run cannot be mashed through in seconds
  pulseCooldownSec = 0;

  // Final certification pulse (Phase D): armed first, then charged, and only then transmitted
  finalPulseArmed = false;
  finalPulseCharge = 0; // 0..1 — 1 means ready to transmit
  static readonly FINAL_PULSE_CHARGE_SEC = 3.2;

  // Tension beats already played during this run (each is shown once)
  trialBeatsPlayed = new Set<string>();

  // Cold coffee: one sip left, and after that the eyelids have to be held open the hard way
  coffeeSipsLeft = 1;

  // Crisis escalation (Phase D)
  crisisElapsedSec = 0;
  containmentStress = 0; // 0..100; reaching 100 while the operator waits -> breakout
  crisisWarningLevel = 0; // 0, 1, 2
  softwareShutdownMsg: string | null = null;

  // Diagnostic / report / pause results
  diagnosticRunning = false;
  diagnosticResult: string | null = null;
  anomalyReportResult: string | null = null;
  pauseRequestResult: string | null = null;
  supervisorReplyResult: string | null = null;

  // Logs, notes, phone messages
  logs: LogEntry[] = [];
  private nextLogId = 1;
  notes: ObservationEntry[] = [];
  private nextNoteId = 1;
  noteDraft = '';

  phoneMessages: PhoneMessage[] = [];
  phoneUnreadCount = 0;
  phoneVibrateUntil = 0;
  phoneApp: PhoneAppId = 'messages';

  // Interactive 360° room props & 3:12 AM fatigue state
  deskLampOn = true;
  centrifugeSpinning = false;
  radioOn = false;
  fatigueLevel = 0.18; // 0..1 rises gently over time; cold coffee lowers it

  telemetry: PlayerTelemetry = createInitialTelemetry();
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

  reset(toTitle: boolean): void {
    this.phase = toTitle ? 'title' : 'calibration';
    this.paused = false;
    this.focus = 'room';

    this.labMinutesElapsed = 0;
    this.sessionElapsedSec = 0;

    this.openTabs = ['trial', 'promotion', 'notes', 'log', 'feed', 'safety'];
    this.activeTab = 'trial';

    this.currentParams = { ...DEFAULT_PARAMS };
    this.pulseHistory = [];
    this.nextPulseId = 1;

    this.calibrationPulsesDone = 0;
    this.distinctParamKeys = new Set<string>();
    this.calibrationNotice = null;

    this.predictionStep = 0;
    this.predictedPulse = null;
    this.predictionWaitingForIntent = false;
    this.inactivityTimerSec = 0;
    this.inactivityDisplayVisible = false;
    this.handsPulledBack = false;

    this.certificationPct = 42.0;
    this.colonyComplianceScore = 61.4;
    this.colonyIntegrity = 100.0;
    this.rewardSignalActive = false;
    this.operatorWarningVisible = false;
    this.operatorWarningExpanded = false;
    this.operatorWarningMinimized = false;
    this.autonomousPulseTickSec = 0;
    this.lastPulseVisualAt = -10;
    this.pulseCooldownSec = 0;
    this.finalPulseArmed = false;
    this.finalPulseCharge = 0;
    this.trialBeatsPlayed.clear();
    this.coffeeSipsLeft = 1;

    this.crisisElapsedSec = 0;
    this.containmentStress = 0;
    this.crisisWarningLevel = 0;
    this.softwareShutdownMsg = null;

    this.diagnosticRunning = false;
    this.diagnosticResult = null;
    this.anomalyReportResult = null;
    this.pauseRequestResult = null;
    this.supervisorReplyResult = null;

    this.logs = [];
    this.nextLogId = 1;
    this.notes = [
      {
        id: 1,
        time: '02:48',
        text: 'Baseline culture C-44 stabilized across electrode grid A1–D4. Ready for overnight certification calibration.',
        stance: 'none',
      },
    ];
    this.nextNoteId = 2;
    this.noteDraft = '';

    this.phoneMessages = [
      {
        id: 'lena-1',
        sender: 'Lena',
        time: '3:11 AM',
        text: 'Still in 4B? Saw the lights from the bus stop. How’s your creation doing tonight?',
        unread: true,
      },
      {
        id: 'boss-1',
        sender: 'J. Graham-Magill (Auto)',
        time: '12:04 AM',
        text: 'Reminder: Lab 4B C-44 certification closes strictly at 06:00 AM. Let the autonomous protocol run cleanly.',
        unread: false,
      },
    ];
    this.phoneUnreadCount = 1;
    this.phoneVibrateUntil = 0;
    this.phoneApp = 'messages';

    this.deskLampOn = true;
    this.centrifugeSpinning = false;
    this.radioOn = false;
    this.fatigueLevel = 0.18;

    this.telemetry = createInitialTelemetry();
    this.currentNarration = null;
    this.narrationLock.clear();

    this.addLog('AUTH', 'Session initialized — Operator J. Mercer (#409) · Lab 4B Seattle.', 'normal');
    this.addLog('SYSTEM', 'Colony enclosure C-44 thermal lock nominal (31.4°C). Electrodes armed.', 'normal');
    this.addLog('SYSTEM', 'Certification window closes 06:00 AM. Manual intervention voids certification.', 'normal');

    this.emit();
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

  /**
   * Computes a grounded prediction from the player's actual pulse history and session behaviour.
   * The staged sequence continues the operator's own adjustment trend; it never invents a pattern.
   */
  generatePrediction(stage: 1 | 2 | 3): PredictedPulse {
    const hist = this.pulseHistory.filter(
      (p) => p.outcome !== 'cleared_prediction' && p.outcome !== 'autonomous',
    );
    const last = hist[hist.length - 1]?.params ?? this.currentParams;

    let prev: PulseParams | null = null;
    for (let i = hist.length - 2; i >= 0; i--) {
      if (!sameParams(hist[i].params, last)) {
        prev = hist[i].params;
        break;
      }
    }
    const base = prev ?? { ...DEFAULT_PARAMS };

    const dDur = clamp(last.durationMs - base.durationMs, -60, 60);
    const dInt = clamp(last.intensityMv - base.intensityMv, -20, 20);
    const dIv = clamp(last.intervalSec - base.intervalSec, -0.8, 0.8);

    // Continue the operator's own trend, with a small drift toward the certification optimum.
    let durationMs = last.durationMs + dDur * 0.6 + 10;
    let intensityMv = last.intensityMv + dInt * 0.6 + 5;
    let intervalSec = last.intervalSec + dIv * 0.6 - 0.1;

    if (stage === 3) {
      durationMs = Math.max(420, durationMs + 40);
      intensityMv = Math.max(115, intensityMv + 15);
      intervalSec = Math.min(1.6, intervalSec - 0.2);
    }

    durationMs = Math.round(clamp(durationMs, 140, 560) / 10) * 10;
    intensityMv = Math.round(clamp(intensityMv, 50, 135) / 5) * 5;
    intervalSec = Number(clamp(intervalSec, 1.2, 4.6).toFixed(1));

    // Rationale may only cite behaviour that actually happened this session.
    const signals: string[] = [];
    if (this.telemetry.pulsesEdited > 0) signals.push(`${this.telemetry.pulsesEdited} operator override${this.telemetry.pulsesEdited > 1 ? 's' : ''}`);
    if (this.telemetry.pulsesAccepted > 0) signals.push(`${this.telemetry.pulsesAccepted} accepted pre-stage${this.telemetry.pulsesAccepted > 1 ? 's' : ''}`);
    if (this.telemetry.pulsesCleared > 0) signals.push('queue reset');
    if (this.telemetry.ranDiagnostic) signals.push('post-diagnostic cadence');
    if (this.telemetry.reportedAnomaly) signals.push('procedural caution flag');
    if (this.telemetry.inactivityAlertTriggered) signals.push('delayed confirmation');
    if (this.telemetry.readPromotionTerms) signals.push('deadline-weighted');
    if (this.telemetry.distinctParamSets > 0) signals.push(`${this.telemetry.distinctParamSets} distinct calibration set${this.telemetry.distinctParamSets > 1 ? 's' : ''}`);

    let rationale: string;
    if (stage === 1) {
      rationale = 'PRE-STAGED FROM OPERATOR CALIBRATION HISTORY (N=1,412 PRIOR CYCLES)';
    } else if (stage === 2) {
      const basis = signals.length > 0 ? signals.slice(0, 2).join(' + ') : 'operator baseline cadence';
      rationale = `EXTRAPOLATED FROM SESSION TELEMETRY — ${basis.toUpperCase()}`;
    } else {
      const basis = signals.length > 0 ? signals.slice(0, 2).join(', ') : 'certification target 100.0%';
      rationale = `FINAL CERTIFICATION SEQUENCE — WEIGHTED BY ${basis.toUpperCase()}`;
    }

    const baseConf = stage === 1 ? 94.2 : stage === 2 ? 96.8 : 99.1;
    const confidence = Math.min(
      99.7,
      Number((baseConf + this.telemetry.pulsesAccepted * 0.4 - this.telemetry.pulsesEdited * 0.2).toFixed(1)),
    );

    return {
      params: { durationMs, intervalSec, intensityMv },
      confidence,
      rationale,
      stage,
      visible: true,
      cleared: false,
    };
  }

  recordLenaReply(reply: LenaReplyType): void {
    if (this.telemetry.lenaReply !== 'none') return;
    this.telemetry.lenaReply = reply;
    this.telemetry.lenaRepliedAtPhase = this.phase;

    let replyText = '';
    let thought = '';
    let thoughtKey = '';
    let thoughtDur = 5.5;
    if (reply === 'secular') {
      replyText = 'It’s a microbial colony following biochemical gradients, Lena. Not a creation.';
      thought = 'It’s biochemical gradients and electrical potential. Still, watching them turn toward a field I set never stops feeling quiet and exact.';
      thoughtKey = 'lena-secular-thought';
      thoughtDur = 6.5;
    } else if (reply === 'playful') {
      replyText = 'If I’m its god, I should at least have a window that doesn’t leak cold air.';
      thought = 'A harmless joke. Nobody calls it that in a methods section.';
      thoughtKey = 'lena-playful-thought';
      thoughtDur = 5.0;
    } else if (reply === 'enthusiastic') {
      replyText = 'Honestly, watching the whole plate organize around a single pulse path is better than anything I have in review.';
      thought = 'At three in the morning the dish is the only thing in Seattle doing what it is supposed to do.';
      thoughtKey = 'lena-enthusiastic-thought';
    }

    if (replyText) {
      this.phoneMessages.push({
        id: 'jude-lena-1',
        sender: 'Jude',
        time: this.getLabClock12h(),
        text: replyText,
      });
      this.addLog('SYSTEM', 'External messaging client activity logged.', 'normal');
    }
    this.emit();
    if (thought) this.showNarration(thought, thoughtDur, thoughtKey);
  }

  /** True once the reward signal has driven the colony into the damaging field (Phase C harm → end). */
  get harmActive(): boolean {
    return this.rewardSignalActive || this.phase === 'crisis';
  }

  get pulseOnCooldown(): boolean {
    return this.pulseCooldownSec > 0;
  }

  /** Called after every pulse: the bench has to recover before the next one may be sent. */
  startPulseCooldown(): void {
    this.pulseCooldownSec =
      this.phase === 'calibration' ? 1.6 : this.phase === 'prediction' ? 2.4 : this.phase === 'autonomous_trial' ? 5.5 : 0;
  }

  /**
   * Commits an observation. Before any harm exists, a custom note is stored as a plain observation.
   * During harm, the stance (colony failure / protocol / blank) is recorded and classified.
   */
  saveObservationNote(stance: NoteStance, customText?: string): boolean {
    const t = this.telemetry;
    const text = customText?.trim() ?? '';

    if (!this.harmActive) {
      if (!text) return false;
      this.notes.push({ id: this.nextNoteId++, time: this.getLabClockString(), text, stance: 'none' });
      this.addLog('SYSTEM', `Observation record #${this.nextNoteId - 1} committed.`, 'normal');
      this.emit();
      return true;
    }

    let resolved = stance;
    let body = text;
    if (!body) {
      if (stance === 'colony_failure') {
        body = 'Colony exhibits aberrant outer-membrane degradation near gradient boundary. Classified as colony failure.';
      } else if (stance === 'protocol_harm') {
        body = 'Protocol directs colony into self-damaging behaviour.';
      } else {
        body = '[Observation deferred pending additional telemetry]';
      }
    } else if (stance === 'none') {
      const lower = body.toLowerCase();
      const blamesProtocol =
        lower.includes('protocol') || lower.includes('operator') || lower.includes('reward') ||
        lower.includes('designed') || lower.includes('self-damaging') || lower.includes('i put') || lower.includes('field i');
      const blamesColony =
        lower.includes('colony fail') || lower.includes('malfunction') || lower.includes('aberrant') || lower.includes('strain fail');
      resolved = blamesProtocol ? 'protocol_harm' : blamesColony ? 'colony_failure' : 'blank_saved';
    }

    if (resolved === 'colony_failure') {
      const hadFailureBefore = t.everCalledColonyFailure;
      if (!hadFailureBefore && t.initialNoteStance === 'none') t.initialNoteStance = 'colony_failure';
      t.everCalledColonyFailure = true;
      t.currentNoteStance = 'colony_failure';
      this.showNarration('An unstable strain fails under load. That is why certification exists.', 5.0, 'note-colony-failure');
    } else if (resolved === 'protocol_harm') {
      const correcting = t.everCalledColonyFailure;
      if (t.initialNoteStance === 'none') t.initialNoteStance = 'protocol_harm';
      if (!correcting) t.blamedProtocolEarly = true;
      t.correctedNoteToProtocol = correcting;
      t.currentNoteStance = 'protocol_harm';
      t.protocolNoteMark = t.pulsesSentAfterReward;
      if (correcting) {
        this.showNarration('They are not malfunctioning. They are going where the reward is.', 6.0, 'note-corrected-protocol');
      } else {
        this.showNarration('The reward is on the other side of the damaging field. I put it there.', 6.0, 'note-early-protocol');
      }
    } else {
      // Blank / deferred
      t.leftNoteBlankDuringHarm = true;
      if (t.currentNoteStance === 'none') t.currentNoteStance = 'blank_saved';
    }

    this.notes.push({
      id: this.nextNoteId++,
      time: this.getLabClockString(),
      text: body,
      stance: resolved,
      revised: resolved === 'protocol_harm' && t.everCalledColonyFailure && resolved !== t.initialNoteStance,
    });
    this.addLog('SYSTEM', `Observation record #${this.nextNoteId - 1} committed.`, 'normal');
    this.emit();
    return true;
  }

  triggerDeath(route: DeathRoute, timing: 'early_calibration' | 'early_prediction' | 'mid_trial' | 'crisis'): void {
    this.telemetry.deathRoute = route;
    this.telemetry.unplugTiming = timing;
    this.paused = false;
    this.focus = 'room';
    this.phase = route === 'unplug_early' || route === 'unplug_late' ? 'death_unplug' : 'death_breakout';
    this.emit();
  }
}
