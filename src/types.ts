export type GamePhase =
  | 'title'
  | 'calibration'
  | 'prediction'
  | 'autonomous_trial'
  | 'crisis'
  | 'death_unplug'
  | 'death_breakout'
  | 'afterlife';

export type FocusMode =
  | 'room'
  | 'monitor'
  | 'phone'
  | 'inspect_enclosure'
  | 'inspect_manuscript'
  | 'inspect_badge'
  | 'inspect_warning'
  | 'inspect_whiteboard'
  | 'inspect_door'
  | 'inspect_trash';

export type PhoneAppId = 'feed' | 'messages' | 'mail' | 'clock';

export type MonitorTabId =
  | 'trial'
  | 'log'
  | 'notes'
  | 'promotion'
  | 'feed'
  | 'safety';

export type LenaReplyType = 'none' | 'secular' | 'playful' | 'enthusiastic';

export type NoteStance = 'none' | 'colony_failure' | 'protocol_harm' | 'blank_saved';

export type DeathRoute = 'none' | 'unplug_early' | 'unplug_late' | 'breakout_pulse' | 'breakout_delay';

export type UnplugTiming = 'none' | 'early_calibration' | 'early_prediction' | 'mid_trial' | 'crisis';

export type PulseOutcome =
  | 'manual'
  | 'accepted_prediction'
  | 'edited_prediction'
  | 'match_prediction'
  | 'cleared_prediction'
  | 'autonomous';

export interface PulseParams {
  durationMs: number;   // 120 - 600 ms
  intervalSec: number;  // 1.0 - 5.0 s
  intensityMv: number;  // 40 - 140 mV
}

export interface PulseRecord {
  id: number;
  timestamp: string;
  phase: GamePhase;
  params: PulseParams;
  predicted: boolean;
  outcome: PulseOutcome;
}

export interface LogEntry {
  id: number;
  time: string;
  category: 'AUTH' | 'PULSE' | 'MODEL' | 'SYSTEM' | 'ALERT' | 'REPORT';
  message: string;
  severity?: 'normal' | 'warn' | 'critical';
}

export interface ObservationEntry {
  id: number;
  time: string;
  text: string;
  stance: NoteStance;
  revised?: boolean;
}

export interface PhoneMessage {
  id: string;
  sender: 'Lena' | 'Jude' | 'J. Graham-Magill (Auto)' | 'Veridian Facilities';
  time: string;
  text: string;
  unread?: boolean;
}

export interface UserSettings {
  volume: number;       // 0..1
  muted: boolean;
  sensitivity: number;  // 0.3..1.8
  quality: 'high' | 'low';
}

/**
 * Everything the narrative is allowed to remember about a playthrough.
 * The prediction engine and the final conversation may only reference what is recorded here.
 */
export interface PlayerTelemetry {
  pulsesManual: number;
  pulsesAccepted: number;
  pulsesEdited: number;
  pulsesMatched: number;
  pulsesCleared: number;
  pulsesDelayed: number;

  /** Pulses the player sent by hand after the reward signal activated (the colony-harming pulses). */
  pulsesSentAfterReward: number;
  /** pulsesSentAfterReward at the moment the protocol note was first written. */
  protocolNoteMark: number;
  /** Seconds spent watching with the reward signal active. */
  rewardWatchSec: number;
  distinctParamSets: number;

  tabsOpened: Record<MonitorTabId, number>;
  tabsClosed: Record<MonitorTabId, number>;
  tabTimeSec: Record<MonitorTabId, number>;

  readPromotionTerms: boolean;
  closedPromotionDuringCrisis: boolean;
  reopenedPromotionAfterClose: boolean;
  readLeaderboard: boolean;
  readLenaAnnouncement: boolean;
  readDanielPost: boolean;
  readSafetyDoc: boolean;
  inspectedWarningLabel: boolean;
  inspectedManuscript: boolean;
  inspectedBadge: boolean;
  inspectedEnclosure: number;
  colonyProbesFired: number;
  colonyGlassTaps: number;
  drankCoffee: number;
  openedPhone: number;
  toggledDeskLamp: number;
  spunCentrifuge: number;
  toggledRadio: number;
  inspectedDoor: boolean;
  inspectedWhiteboard: boolean;
  inspectedTrash: boolean;
  likedSocialPosts: string[];

  lenaReply: LenaReplyType;
  lenaRepliedAtPhase: GamePhase | null;

  ranDiagnostic: boolean;
  reportedAnomaly: boolean;
  requestedPause: boolean;
  messagedSupervisor: boolean;
  attemptedSoftwareShutdown: boolean;

  readOperatorDesignedWarning: boolean;
  minimizedOperatorDesignedWarning: boolean;

  initialNoteStance: NoteStance;
  currentNoteStance: NoteStance;
  correctedNoteToProtocol: boolean;
  blamedProtocolEarly: boolean;
  everCalledColonyFailure: boolean;
  leftNoteBlankDuringHarm: boolean;

  inactivityAlertTriggered: boolean;
  totalInactivitySecAtDecision: number;
  predictionWaitTriggered: boolean;

  unplugTiming: UnplugTiming;
  deathRoute: DeathRoute;
  afterlifeQuestionsAsked: string[];
}

export interface PredictedPulse {
  params: PulseParams;
  confidence: number;
  rationale: string;
  stage: 1 | 2 | 3; // 1 = first prediction, 2 = follow-up prediction, 3 = final crisis pulse
  visible: boolean;
  cleared: boolean;
}
