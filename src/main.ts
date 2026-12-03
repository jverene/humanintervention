import './styles.css';
import { GameState, sameParams, saveSettings } from './state/GameState';
import { AudioEngine } from './audio/AudioEngine';
import { InteractId, LabScene } from './scene/LabScene';
import { WorkstationUI } from './ui/WorkstationUI';
import { AfterlifeChoice, AfterlifeDialogue } from './narrative/AfterlifeDialogue';
import { FocusMode, LenaReplyType, LogEntry, NoteStance, PulseParams } from './types';

interface ScheduledBeat {
  atSec: number;
  fn: () => void;
}

class HumanInterventionGame {
  private state = new GameState();
  private audio = new AudioEngine();
  private lab: LabScene;
  private ui: WorkstationUI;
  private afterlife: AfterlifeDialogue | null = null;

  // DOM elements
  private canvas: HTMLCanvasElement;
  private titleOverlay: HTMLElement;
  private pauseOverlay: HTMLElement;
  private pausePhaseTag: HTMLElement;
  private monitorOverlay: HTMLElement;
  private phoneOverlay: HTMLElement;
  private inspectOverlay: HTMLElement;
  private afterlifeOverlay: HTMLElement;
  private transitionFlash: HTMLElement;
  private reticleLayer: HTMLElement;
  private reticleEl: HTMLElement;
  private holdRingFg: SVGCircleElement;
  private interactPrompt: HTMLElement;
  private interactKey: HTMLElement;
  private interactLabel: HTMLElement;
  private narrationBox: HTMLElement;
  private controlHint: HTMLElement;
  private cornerControls: HTMLElement;
  private btnReturnRoom: HTMLElement;
  private btnMuteIndicator: HTMLElement;
  private eyelidTop: HTMLElement;
  private eyelidBottom: HTMLElement;
  private fatigueVignette: HTMLElement;

  // Settings DOM
  private settingVolume: HTMLInputElement;
  private settingVolumeVal: HTMLElement;
  private settingMute: HTMLInputElement;
  private settingSensitivity: HTMLInputElement;
  private settingSensitivityVal: HTMLElement;
  private settingQuality: HTMLSelectElement;

  // Pause-safe narrative beats & transition timeouts
  private scheduledBeats: ScheduledBeat[] = [];
  private activeTimeouts: number[] = [];
  private lastFrameTime = performance.now();

  constructor() {
    this.canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
    this.titleOverlay = document.getElementById('title-overlay')!;
    this.pauseOverlay = document.getElementById('pause-overlay')!;
    this.pausePhaseTag = document.getElementById('pause-phase-tag')!;
    this.monitorOverlay = document.getElementById('monitor-overlay')!;
    this.phoneOverlay = document.getElementById('phone-overlay')!;
    this.inspectOverlay = document.getElementById('inspect-overlay')!;
    this.afterlifeOverlay = document.getElementById('afterlife-overlay')!;
    this.transitionFlash = document.getElementById('transition-flash')!;
    this.reticleLayer = document.getElementById('reticle-layer')!;
    this.reticleEl = document.getElementById('reticle')!;
    this.holdRingFg = document.getElementById('hold-ring-progress') as unknown as SVGCircleElement;
    this.interactPrompt = document.getElementById('interact-prompt')!;
    this.interactKey = document.getElementById('interact-key')!;
    this.interactLabel = document.getElementById('interact-label')!;
    this.narrationBox = document.getElementById('narration-box')!;
    this.controlHint = document.getElementById('control-hint')!;
    this.cornerControls = document.getElementById('corner-controls')!;
    this.btnReturnRoom = document.getElementById('btn-return-room')!;
    this.btnMuteIndicator = document.getElementById('btn-mute-indicator')!;
    this.eyelidTop = document.getElementById('eyelid-top')!;
    this.eyelidBottom = document.getElementById('eyelid-bottom')!;
    this.fatigueVignette = document.getElementById('fatigue-vignette')!;

    this.settingVolume = document.getElementById('setting-volume') as HTMLInputElement;
    this.settingVolumeVal = document.getElementById('setting-volume-val')!;
    this.settingMute = document.getElementById('setting-mute') as HTMLInputElement;
    this.settingSensitivity = document.getElementById('setting-sensitivity') as HTMLInputElement;
    this.settingSensitivityVal = document.getElementById('setting-sensitivity-val')!;
    this.settingQuality = document.getElementById('setting-quality') as HTMLSelectElement;

    this.lab = new LabScene(this.canvas, () => this.audio.playFluorescentFlicker());
    this.ui = new WorkstationUI(this.state, {
      onSendManualOrEditedPulse: (params, isEdit) => this.handleSendManualOrEditedPulse(params, isEdit),
      onAcceptPrediction: () => this.handleAcceptPrediction(),
      onClearPredictionQueue: () => this.handleClearPredictionQueue(),
      onStartAutonomousTrial: () => this.handleStartAutonomousTrial(),
      onSendNextTrialPulse: () => this.handleSendNextTrialPulse(),
      onRunDiagnostic: () => this.handleRunDiagnostic(),
      onReportAnomaly: () => this.handleReportAnomaly(),
      onRequestPause: () => this.handleRequestPause(),
      onMessageSupervisor: () => this.handleMessageSupervisor(),
      onAttemptSoftwareShutdown: () => this.handleAttemptSoftwareShutdown(),
      onReadOperatorWarning: () => this.handleReadOperatorWarning(),
      onMinimizeOperatorWarning: () => this.handleMinimizeOperatorWarning(),
      onReadLenaAnnouncement: () => this.handleReadLenaAnnouncement(),
      onReadDanielPost: () => this.handleReadDanielPost(),
      onSaveNote: (stance, text) => this.handleSaveNote(stance, text),
      onReplyLena: (reply) => this.handleReplyLena(reply),
      onColonyProbe: (nx, ny, repel) => this.handleColonyProbe(nx, ny, repel),
      onColonyTapGlass: () => this.handleColonyTapGlass(),
      onCloseOverlay: () => this.setFocus('room'),
      onUserTouchedControl: () => this.handleUserTouchedControl(),
      onUiClickSound: () => this.audio.playUiTick(true),
      onAfterlifeChoice: (id) => this.handleAfterlifeChoice(id),
      onRestart: () => this.restartGame(false),
      onReturnToTitle: () => this.restartGame(true),
    });

    this.applySettingsToSystems();
    this.syncSettingsControls();
    this.bindGlobalEvents();
    this.state.subscribe(() => this.syncUiOverlays());
    this.syncUiOverlays();

    requestAnimationFrame((t) => this.tick(t));
  }

  private scheduleBeat(delaySec: number, fn: () => void): void {
    this.scheduledBeats.push({ atSec: this.state.sessionElapsedSec + delaySec, fn });
  }

  private scheduleTransition(ms: number, fn: () => void): void {
    const id = window.setTimeout(() => {
      this.activeTimeouts = this.activeTimeouts.filter((x) => x !== id);
      fn();
    }, ms);
    this.activeTimeouts.push(id);
  }

  private clearAllTimers(): void {
    this.scheduledBeats = [];
    for (const id of this.activeTimeouts) {
      window.clearTimeout(id);
    }
    this.activeTimeouts = [];
  }

  private applySettingsToSystems(): void {
    const s = this.state.settings;
    this.audio.setSettings(s.volume, s.muted);
    this.lab.setQuality(s.quality);
    this.btnMuteIndicator.textContent = s.muted ? 'Audio: Muted' : 'Audio: On';
    saveSettings(s);
  }

  private syncSettingsControls(): void {
    const s = this.state.settings;
    this.settingVolume.value = String(Math.round(s.volume * 100));
    this.settingVolumeVal.textContent = `${Math.round(s.volume * 100)}%`;
    this.settingMute.checked = s.muted;
    this.settingSensitivity.value = String(Math.round(s.sensitivity * 100));
    this.settingSensitivityVal.textContent = `${s.sensitivity.toFixed(1)}x`;
    this.settingQuality.value = s.quality;
    this.btnMuteIndicator.textContent = s.muted ? 'Audio: Muted' : 'Audio: On';
  }

  private beginSession(): void {
    this.audio.unlock();
    this.state.phase = 'calibration';
    this.titleOverlay.classList.add('hidden');
    this.cornerControls.classList.remove('hidden');
    this.audio.playUiTick(false);
    this.state.showNarration(
      '3:12 a.m. Three calibration pulses, then the autonomous trial. If certification clears before six, May stops being a problem.',
      7.5,
      'opening-thought',
    );
    this.hintDismissed = false;
    this.syncUiOverlays();
    this.requestPointerLock();
    this.refreshLookHint();

    this.scheduleBeat(3.2, () => {
      if (this.state.phase === 'calibration') {
        this.audio.playPhoneVibrate();
        this.state.phoneVibrateUntil = this.state.sessionElapsedSec + 1.1;
      }
    });
  }

  private toggleMute(): void {
    this.state.settings.muted = !this.state.settings.muted;
    this.applySettingsToSystems();
    this.syncSettingsControls();
  }

  private togglePause(): void {
    this.setPaused(!this.state.paused);
  }

  private setPaused(paused: boolean): void {
    if (this.state.phase === 'title' || this.state.phase === 'death_unplug' || this.state.phase === 'death_breakout') {
      return;
    }
    this.state.paused = paused;
    if (paused) {
      if (document.pointerLockElement) document.exitPointerLock();
      if (this.holdTargetId === 'power_supply') this.lab.endReach();
    }
    this.eKeyDown = false;
    this.holdProgress = 0;
    this.holdTargetId = null;
    this.updateHoldRingVisual();
    this.syncUiOverlays();
    if (!paused) this.requestPointerLock();
    this.refreshLookHint();
  }
}
