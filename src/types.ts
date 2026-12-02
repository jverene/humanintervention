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

export interface PredictedPulse {
  params: PulseParams;
  confidence: number;
  rationale: string;
  stage: 1 | 2 | 3; // 1 = first prediction, 2 = follow-up prediction, 3 = final crisis pulse
  visible: boolean;
  cleared: boolean;
}
