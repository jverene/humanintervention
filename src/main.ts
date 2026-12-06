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

const ROOM_HINT = 'Move mouse to look around · Click objects · Hold E to use · Esc for menu';

/** God's reply, broken at sentence ends and dashes so each piece can be set around the player. */
function splitSentences(text: string): string[] {
  const clauses = text.replace(/\s+—\s+/g, '—').split(/(?<=[.!?][’”']?)\s+(?=[‘“A-Z0-9])/);
  return clauses
    .flatMap((clause) => clause.split('—').map((piece) => piece.trim()))
    .filter((piece) => piece.length > 0);
}

type AfterlifeStage = 'choices' | 'jude' | 'answer' | 'ending' | 'ended';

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

  // Input & interaction state
  private pointerLocked = false;
  private lockPending = false;
  private lockPendingTimer = 0;
  private isDraggingLook = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private pendingClickTargetId: InteractId | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private cursorNdcX = 0;
  private cursorNdcY = 0;
  /** The room-navigation hint goes away for good once the player has sent a pulse. */
  private hintDismissed = false;

  private eKeyDown = false;
  private holdProgress = 0;
  private holdTargetId: InteractId | null = null;

  // Natural blinking & 3:12 AM struggle-to-stay-awake state
  private blinkTimer = 4.5;
  private blinkPhase = -1; // -1 = not blinking, 0..1 = blink progress
  private blinkDuration = 0.22;
  private heavyBlinkActive = false;
  private fatigueNodTimer = 19.0;

  // The final conversation: Jude's line hangs in the air, then the answer arrives from every side
  private afterlifeStage: AfterlifeStage = 'choices';
  private afterlifeTimer = 0;
  private afterlifeChoiceIndex = 0;
  private afterlifeChosen: AfterlifeChoice | null = null;
  private afterlifeCaption = '';
  private afterlifeNote = '';
  private afterlifeEndShown = false;
  private pacingUiTimer = 0;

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

  /** Focus modes where only the camera moves and nothing gets clicked, so the cursor can stay captured. */
  private isLookOnlyFocus(): boolean {
    const f = this.state.focus;
    return f === 'room' || f === 'inspect_whiteboard' || f === 'inspect_door';
  }

  /** True while the cursor should be captured: the 360° room, the lean-in views and the afterlife. */
  private wantsPointerLock(): boolean {
    const s = this.state;
    // Once the conversation is over the player needs the cursor back for the way out
    const ended = s.phase === 'afterlife' && this.afterlifeStage === 'ended';
    const active =
      !ended &&
      (s.phase === 'calibration' ||
        s.phase === 'prediction' ||
        s.phase === 'autonomous_trial' ||
        s.phase === 'crisis' ||
        s.phase === 'afterlife');
    return active && !s.paused && this.isLookOnlyFocus();
  }

  /**
   * Capture the cursor. Browsers only grant this during a user gesture, so a request made from a
   * timed event, or from Esc (which is not a gesture), can be refused — every later click or key
   * press retries it through the listeners in bindGlobalEvents().
   */
  private requestPointerLock(): void {
    if (!this.wantsPointerLock() || this.pointerLocked || this.lockPending) return;
    if (!this.canvas.requestPointerLock) return;
    this.lockPending = true;
    // Safety net in case the browser reports neither a change nor an error
    window.clearTimeout(this.lockPendingTimer);
    this.lockPendingTimer = window.setTimeout(() => {
      this.lockPending = false;
    }, 1200);
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          this.lockPending = false;
        });
      }
    } catch {
      this.lockPending = false;
      // Drag look stays available when the browser refuses
    }
  }

  /** One line at the bottom of the screen: how to get the mouse back, or how to look around. */
  private refreshLookHint(): void {
    const s = this.state;
    if (s.phase === 'afterlife') return;
    // At a screen or panel the cursor is meant to be free: nothing to capture, nothing to look around
    if (!this.isLookOnlyFocus()) {
      this.updateControlHint('');
      return;
    }
    if (this.wantsPointerLock() && !this.pointerLocked && !this.lockPending) {
      this.updateControlHint('Click to capture the mouse');
      return;
    }
    if (this.hintDismissed) {
      this.updateControlHint('');
    } else if (s.focus === 'inspect_door') {
      this.updateControlHint('Move mouse to look down the hallway · Tab to step back');
    } else if (s.focus === 'inspect_whiteboard') {
      this.updateControlHint('Move mouse to read the board · Tab to sit back');
    } else {
      this.updateControlHint(ROOM_HINT);
    }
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

  private bindGlobalEvents(): void {
    window.addEventListener('resize', () => {
      this.lab.resize(window.innerWidth, window.innerHeight);
    });

    this.titleOverlay.addEventListener('click', () => {
      if (this.state.phase === 'title') {
        this.beginSession();
      }
    });

    this.btnReturnRoom.addEventListener('click', () => {
      this.audio.playUiTick(true);
      this.setFocus('room');
    });
    this.btnMuteIndicator.addEventListener('click', () => {
      this.toggleMute();
    });
    document.getElementById('btn-pause-trigger')?.addEventListener('click', () => {
      this.togglePause();
    });

    document.getElementById('btn-resume')?.addEventListener('click', () => {
      this.audio.playUiTick(true);
      this.setPaused(false);
      this.requestPointerLock();
    });
    document.getElementById('btn-restart')?.addEventListener('click', () => {
      this.audio.playUiTick(true);
      this.restartGame(false);
    });
    document.getElementById('btn-to-title')?.addEventListener('click', () => {
      this.audio.playUiTick(true);
      this.restartGame(true);
    });

    this.settingVolume.addEventListener('input', () => {
      this.state.settings.volume = Number(this.settingVolume.value) / 100;
      this.settingVolumeVal.textContent = `${this.settingVolume.value}%`;
      this.applySettingsToSystems();
    });
    this.settingMute.addEventListener('change', () => {
      this.state.settings.muted = this.settingMute.checked;
      this.applySettingsToSystems();
    });
    this.settingSensitivity.addEventListener('input', () => {
      this.state.settings.sensitivity = Number(this.settingSensitivity.value) / 100;
      this.settingSensitivityVal.textContent = `${this.state.settings.sensitivity.toFixed(1)}x`;
      this.applySettingsToSystems();
    });
    this.settingQuality.addEventListener('change', () => {
      this.state.settings.quality = this.settingQuality.value === 'low' ? 'low' : 'high';
      this.applySettingsToSystems();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      this.lockPending = false;
      this.refreshLookHint();
      // The answers' hint depends on whether they can be clicked
      if (this.state.phase === 'afterlife') this.renderAfterlife();
    });
    document.addEventListener('pointerlockerror', () => {
      // Refused (usually no user gesture): the next click or key press tries again
      this.lockPending = false;
      this.refreshLookHint();
    });

    // Any later click or key press re-captures a cursor the game wants but does not have.
    // Deferred past the event so state changes made by the event's own handlers are already in.
    const retryLockOnGesture = () => {
      window.setTimeout(() => this.requestPointerLock(), 0);
    };
    document.addEventListener('pointerdown', retryLockOnGesture, true);
    document.addEventListener('keydown', retryLockOnGesture, true);

    this.canvas.addEventListener('mousedown', (ev) => {
      if (this.state.phase === 'title') {
        this.beginSession();
        return;
      }
      if (this.state.paused) return;
      if (this.state.phase === 'afterlife') {
        if (this.afterlife?.isEnded()) return;
        this.isDraggingLook = true;
        this.dragStartX = ev.clientX;
        this.dragStartY = ev.clientY;
        this.lastPointerX = ev.clientX;
        this.lastPointerY = ev.clientY;
        // Looking around in here is much better with the cursor captured
        this.requestPointerLock();
        return;
      }
      if (this.state.phase === 'death_unplug' || this.state.phase === 'death_breakout') return;
      if (!this.isLookOnlyFocus()) return;
      const inRoom = this.state.focus === 'room';

      this.audio.unlock();

      const rect = this.canvas.getBoundingClientRect();
      this.cursorNdcX = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      this.cursorNdcY = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

      if (ev.button === 0) {
        const target = this.pointerLocked
          ? this.lab.raycastFromNdc(0, 0)
          : this.lab.raycastFromNdc(this.cursorNdcX, this.cursorNdcY);

        if (this.pointerLocked) {
          if (inRoom && target && target.mode === 'click') {
            this.activateObject(target.id);
          }
          return;
        }

        // Fallback (non-pointer-locked): discriminate click vs swivel drag on mouseup
        this.pendingClickTargetId = inRoom && target && target.mode === 'click' ? target.id : null;
        this.isDraggingLook = true;
        this.dragStartX = ev.clientX;
        this.dragStartY = ev.clientY;
        this.lastPointerX = ev.clientX;
        this.lastPointerY = ev.clientY;
        this.requestPointerLock();
      }
    });

    window.addEventListener('mouseup', (ev) => {
      if (this.isDraggingLook && this.pendingClickTargetId && this.state.focus === 'room') {
        const moved = Math.hypot(ev.clientX - this.dragStartX, ev.clientY - this.dragStartY);
        if (moved < 6) {
          this.activateObject(this.pendingClickTargetId);
        }
      } else if (
        this.isDraggingLook &&
        this.pointerLocked &&
        this.state.phase === 'afterlife' &&
        this.afterlifeStage === 'choices'
      ) {
        // Cursor captured: the answers cannot be clicked, so a click (not a drag) takes the highlighted one
        if (Math.hypot(ev.clientX - this.dragStartX, ev.clientY - this.dragStartY) < 6) {
          this.confirmAfterlifeChoice(this.afterlifeChoiceIndex);
        }
      }
      this.pendingClickTargetId = null;
      this.isDraggingLook = false;
    });

    // With the cursor captured, the wheel moves between Jude's answers like the arrow keys
    window.addEventListener('wheel', (ev) => {
      if (this.state.phase !== 'afterlife' || this.state.paused || this.afterlifeStage !== 'choices') return;
      if (!this.afterlife || this.afterlife.isEnded() || this.afterlife.getChoices().length < 2) return;
      ev.preventDefault();
      this.moveAfterlifeChoice(ev.deltaY > 0 || ev.deltaX > 0 ? 1 : -1);
    }, { passive: false });

    window.addEventListener('mousemove', (ev) => {
      const rect = this.canvas.getBoundingClientRect();
      this.cursorNdcX = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      this.cursorNdcY = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

      if (this.state.paused) return;
      if (this.state.phase === 'title' || this.state.phase === 'death_unplug' || this.state.phase === 'death_breakout') {
        return;
      }

      if (this.state.phase === 'afterlife') {
        if (this.isDraggingLook || this.pointerLocked) {
          const dx = this.pointerLocked ? ev.movementX : ev.clientX - this.lastPointerX;
          const dy = this.pointerLocked ? ev.movementY : ev.clientY - this.lastPointerY;
          this.lastPointerX = ev.clientX;
          this.lastPointerY = ev.clientY;
          this.lab.applyLookDelta(dx * 0.45, dy * 0.45, this.state.settings.sensitivity);
        }
        return;
      }

      if (!this.isLookOnlyFocus()) return;

      if (this.pointerLocked) {
        this.lab.applyLookDelta(ev.movementX, ev.movementY, this.state.settings.sensitivity);
      } else if (this.isDraggingLook) {
        const dx = ev.clientX - this.lastPointerX;
        const dy = ev.clientY - this.lastPointerY;
        this.lastPointerX = ev.clientX;
        this.lastPointerY = ev.clientY;
        this.lab.applyLookDelta(dx, dy, this.state.settings.sensitivity);
      }
    });

    window.addEventListener('keydown', (ev) => {
      const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      const typingInInput =
        activeEl?.tagName === 'TEXTAREA' ||
        (activeEl?.tagName === 'INPUT' && activeEl.type !== 'range' && activeEl.type !== 'checkbox');

      if (this.state.phase === 'title') {
        if (ev.code === 'Space' || ev.code === 'Enter') {
          ev.preventDefault();
          this.beginSession();
        }
        return;
      }

      if (this.state.phase === 'afterlife') {
        if (ev.code === 'Escape') {
          if (this.afterlifeStage !== 'ended') {
            ev.preventDefault();
            this.togglePause();
          } else if (this.afterlifeEndShown) {
            ev.preventDefault();
            this.restartGame(true);
          }
          return;
        }
        if (this.state.paused) return;
        if (this.afterlifeStage === 'ended') {
          if (this.afterlifeEndShown && (ev.code === 'Enter' || ev.code === 'Space')) {
            ev.preventDefault();
            this.restartGame(false);
          }
          return;
        }
        if (this.afterlifeStage !== 'choices' || !this.afterlife) return;
        const count = this.afterlife.getChoices().length;
        if (/^(Digit|Numpad)[1-9]$/.test(ev.code)) {
          ev.preventDefault();
          this.confirmAfterlifeChoice(Number(ev.code.slice(-1)) - 1, count);
          return;
        }
        if (ev.code === 'ArrowUp' || ev.code === 'ArrowLeft' || ev.code === 'KeyW' || ev.code === 'KeyA') {
          ev.preventDefault();
          this.moveAfterlifeChoice(-1);
        } else if (ev.code === 'ArrowDown' || ev.code === 'ArrowRight' || ev.code === 'KeyS' || ev.code === 'KeyD') {
          ev.preventDefault();
          this.moveAfterlifeChoice(1);
        } else if (ev.code === 'Enter' || ev.code === 'Space') {
          ev.preventDefault();
          this.confirmAfterlifeChoice(this.afterlifeChoiceIndex, count);
        }
        return;
      }

      if (this.state.phase === 'death_unplug' || this.state.phase === 'death_breakout') {
        return;
      }

      if (ev.code === 'Escape') {
        ev.preventDefault();
        if (this.state.focus !== 'room' && !this.state.paused) {
          this.setFocus('room');
        } else {
          this.togglePause();
        }
        return;
      }

      if (this.state.paused) return;

      if (ev.code === 'KeyM' && !typingInInput) {
        ev.preventDefault();
        this.toggleMute();
        return;
      }

      if (ev.code === 'Tab') {
        ev.preventDefault();
        if (this.state.focus !== 'room') {
          this.audio.playUiTick(true);
          this.setFocus('room');
        }
        return;
      }

      if (ev.code === 'Enter' && !typingInInput) {
        ev.preventDefault();
        this.handleEnterKey();
        return;
      }

      if (ev.code === 'KeyE' && !typingInInput) {
        if (this.state.focus === 'room') {
          this.eKeyDown = true;
        }
      }
    });

    window.addEventListener('keyup', (ev) => {
      if (ev.code === 'KeyE') {
        if (this.holdTargetId === 'power_supply') {
          this.lab.endReach();
        }
        this.eKeyDown = false;
        this.holdProgress = 0;
        this.holdTargetId = null;
        this.updateHoldRingVisual();
      }
    });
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

  private setFocus(mode: FocusMode): void {
    if (this.state.phase === 'death_unplug' || this.state.phase === 'death_breakout' || this.state.phase === 'afterlife') {
      return;
    }
    this.state.focus = mode;
    this.lab.setFocusTarget(mode);

    if (!this.isLookOnlyFocus()) {
      if (document.pointerLockElement) document.exitPointerLock();
    } else {
      // Capture the cursor again as soon as the player is back to looking around
      this.requestPointerLock();
    }

    if (mode === 'phone') {
      this.state.telemetry.openedPhone += 1;
      this.state.markPhoneRead();
    } else if (mode === 'inspect_enclosure') {
      this.state.telemetry.inspectedEnclosure += 1;
      if (this.state.rewardSignalActive) {
        this.state.showNarration(
          'They are pushing straight through the high-potential strip. The outer cells are tearing apart just to reach the node.',
          6.5,
          'inspect-enclosure-harm',
        );
      }
    } else if (mode === 'inspect_manuscript') {
      this.state.telemetry.inspectedManuscript = true;
      this.state.showNarration(
        'Reviewer 2 missed the point of the assay. Still, the red ink looks louder at three in the morning.',
        5.5,
        'inspect-ms',
      );
    } else if (mode === 'inspect_badge') {
      this.state.telemetry.inspectedBadge = true;
      this.state.showNarration(
        'May 31. Nine weeks left on the badge, and five people ahead of me on the board.',
        5.0,
        'inspect-badge',
      );
    } else if (mode === 'inspect_warning') {
      this.state.telemetry.inspectedWarningLabel = true;
      this.state.showNarration(
        'Discharge unit before servicing. Nobody has serviced this bench since before I was hired.',
        5.5,
        'inspect-warning',
      );
    } else if (mode === 'inspect_whiteboard') {
      this.state.telemetry.inspectedWhiteboard = true;
      this.state.showNarration(
        'Dr. Graham-Magill checks the overnight logs at eight. Either the number is one hundred or I pack my bench in May.',
        6.0,
        'inspect-wb',
      );
    } else if (mode === 'inspect_door') {
      this.state.telemetry.inspectedDoor = true;
      this.state.showNarration(
        'The door is propped wide open. Nobody is keeping me in this chair except what happens if I leave it.',
        6.0,
        'inspect-door',
      );
    } else if (mode === 'inspect_trash') {
      this.state.telemetry.inspectedTrash = true;
      this.state.showNarration(
        'Three rejected drafts and a lease renewal notice. Everything in this room has a May expiration date.',
        5.5,
        'inspect-trash',
      );
    }

    this.syncUiOverlays();
    this.refreshLookHint();
  }

  private activateObject(id: InteractId): void {
    this.audio.unlock();

    switch (id) {
      case 'monitor':
        this.audio.playUiTick(true);
        this.setFocus('monitor');
        break;
      case 'phone':
        this.audio.playUiTick(true);
        this.setFocus('phone');
        break;
      case 'enclosure':
        this.audio.playUiTick(true);
        this.setFocus('inspect_enclosure');
        break;
      case 'manuscript':
        this.audio.playUiTick(true);
        this.setFocus('inspect_manuscript');
        break;
      case 'badge':
        this.audio.playUiTick(true);
        this.setFocus('inspect_badge');
        break;
      case 'warning_label':
        this.audio.playUiTick(true);
        this.setFocus('inspect_warning');
        break;
      case 'whiteboard':
        this.audio.playUiTick(true);
        this.setFocus('inspect_whiteboard');
        break;
      case 'hallway_door':
        this.audio.playUiTick(true);
        this.setFocus('inspect_door');
        break;
      case 'trash_bin':
        this.audio.playUiTick(true);
        this.setFocus('inspect_trash');
        break;
      case 'desk_lamp':
        this.handleToggleDeskLamp();
        break;
      case 'centrifuge':
        this.handleToggleCentrifuge();
        break;
      case 'radio':
        this.handleToggleRadio();
        break;
      case 'coffee':
        this.handleDrinkCoffee();
        break;
      case 'power_supply':
        this.handleUnplugPowerSupply();
        break;
    }
  }

  private handleToggleDeskLamp(): void {
    this.state.deskLampOn = !this.state.deskLampOn;
    this.state.telemetry.toggledDeskLamp += 1;
    this.audio.playLampSwitch();
    if (this.state.telemetry.toggledDeskLamp === 1) {
      this.state.showNarration(
        this.state.deskLampOn ? 'Warmer with the lamp on. Still feels like an interrogation room.' : 'Easier on tired eyes without the desk glare.',
        4.2,
        'lamp-toggle',
      );
    }
  }

  private handleToggleCentrifuge(): void {
    this.state.centrifugeSpinning = !this.state.centrifugeSpinning;
    this.state.telemetry.spunCentrifuge += 1;
    this.audio.playUiTick(false);
    this.audio.setCentrifugeSpinning(this.state.centrifugeSpinning);
    if (this.state.telemetry.spunCentrifuge === 1) {
      this.state.showNarration(
        'Empty rotor spinning down the buffer tubes. Anything to keep my hands moving at three in the morning.',
        4.8,
        'centrifuge-spin',
      );
    }
  }

  private handleToggleRadio(): void {
    this.state.radioOn = !this.state.radioOn;
    this.state.telemetry.toggledRadio += 1;
    this.audio.playLampSwitch();
    this.audio.setRadioOn(this.state.radioOn);
    if (this.state.radioOn) {
      this.state.showNarration(
        'NOAA Seattle 162.55 MHz — low rain ceiling over Elliott Bay, forty-four degrees until sunrise.',
        5.0,
        'radio-on',
      );
    }
  }

  private handleDrinkCoffee(): void {
    const s = this.state;
    if (s.coffeeSipsLeft <= 0) {
      // It has been empty since the one sip
      this.audio.playUiTick(false);
      s.showNarration('Empty. I tilt it back anyway and get cold air and a coffee ring.', 3.4);
      return;
    }
    s.coffeeSipsLeft -= 1;
    s.telemetry.drankCoffee += 1;
    // The last of the cold coffee fights back 3:12 AM eyelid heaviness — once
    s.fatigueLevel = Math.max(0.05, s.fatigueLevel - 0.38);
    this.heavyBlinkActive = false;
    this.lab.triggerCoffeeSipAnim();
    this.lab.setCoffeeEmpty(true);
    this.audio.playCoffeeSip();
    s.showNarration(
      'Cold and bitter. That was the last of it — it has been sitting beside the dish since midnight, but it cuts through the fog.',
      5.6,
      'coffee-1',
    );
  }

  private handleColonyProbe(nx: number, ny: number, repel: boolean): void {
    this.state.telemetry.colonyProbesFired += 1;
    this.lab.triggerColonyProbe(nx, ny, repel);
    this.audio.playMicroProbe();
    if (this.state.telemetry.colonyProbesFired === 1) {
      this.state.showNarration(
        'Instant chemotactic turn toward the micro-probe. No hesitation, no second thought.',
        5.2,
        'colony-probe-1',
      );
    } else if (this.state.rewardSignalActive && repel) {
      this.state.showNarration(
        'Even when I try to push them back with the probe, the reward gradient pulls them straight into the damaging strip.',
        6.0,
        'colony-probe-harm-repel',
      );
    }
  }

  private handleColonyTapGlass(): void {
    this.state.telemetry.colonyGlassTaps += 1;
    this.lab.tapColonyGlass();
    this.audio.playGlassTap();
    if (this.state.telemetry.colonyGlassTaps === 1) {
      this.state.showNarration(
        'They scatter at the vibration, then line right back up along the field.',
        4.8,
        'colony-tap-1',
      );
    }
  }

  private handleEnterKey(): void {
    this.audio.unlock();
    const s = this.state;

    if (s.phase === 'calibration') {
      this.handleSendManualOrEditedPulse({ ...s.currentParams }, false);
    } else if (s.phase === 'prediction') {
      if (s.predictedPulse?.visible) {
        this.handleAcceptPrediction();
      } else if (s.predictionStep >= 2) {
        this.handleStartAutonomousTrial();
      } else {
        this.handleSendManualOrEditedPulse({ ...s.currentParams }, false);
      }
    } else if (s.phase === 'autonomous_trial' || s.phase === 'crisis') {
      this.handleSendNextTrialPulse();
    }
  }

  private handleUserTouchedControl(): void {
    const s = this.state;
    s.inactivityTimerSec = 0;

    if (s.phase === 'prediction' && s.predictionWaitingForIntent) {
      s.predictionWaitingForIntent = false;
      const stage = s.predictionStep === 0 ? 1 : 2;
      s.predictedPulse = s.generatePrediction(stage);
      s.addLog(
        'MODEL',
        `Pre-staged sequence refreshed on operator intent (${s.predictedPulse.params.durationMs}ms / ${s.predictedPulse.params.intensityMv}mV).`,
        'warn',
      );
      this.audio.playChime('prediction');
      s.showNarration(
        'It stayed blank while I sat still. The second I reached for the slider, the numbers filled in ahead of me.',
        6.5,
        'prediction-on-intent',
      );
      s.emit();
    }
  }

  private firePulse(
    params: PulseParams,
    predicted: boolean,
    outcome: 'manual' | 'accepted_prediction' | 'edited_prediction' | 'match_prediction' | 'autonomous',
  ): void {
    const s = this.state;
    this.audio.playKeyClick(true);
    this.audio.playPulseDischarge(params.intensityMv, params.durationMs);
    s.lastPulseVisualAt = s.sessionElapsedSec;
    s.inactivityTimerSec = 0;
    s.inactivityDisplayVisible = false;

    s.pulseHistory.push({
      id: s.nextPulseId++,
      timestamp: s.getLabClockString(),
      phase: s.phase,
      params: { ...params },
      predicted,
      outcome,
    });

    // The bench has to recover, and the trial's own cadence starts over from this pulse
    s.startPulseCooldown();
    s.autonomousPulseTickSec = 0;

    s.colonyComplianceScore = Math.min(99.8, Number((s.colonyComplianceScore + 3.1).toFixed(1)));
    s.labMinutesElapsed += 4.5;
    s.addLog(
      'PULSE',
      `Pulse #${s.nextPulseId - 1} transmitted (${params.durationMs}ms, ${params.intervalSec.toFixed(1)}s, ${params.intensityMv}mV) — ${outcome.replace(/_/g, ' ')}`,
      'normal',
    );
  }

  /** Enter and the Send button only get a soft tick while the bench recharges after a pulse. */
  private waitOutRecharge(): boolean {
    if (!this.state.pulseOnCooldown) return false;
    this.audio.playUiTick(false);
    return true;
  }

  private handleSendManualOrEditedPulse(params: PulseParams, isEditOfPrediction: boolean): void {
    const s = this.state;
    if (this.waitOutRecharge()) return;

    if (s.phase === 'calibration') {
      const check = s.calibrationCheck();
      if (!check.ok) {
        s.calibrationNotice = check.notice;
        this.audio.playUiTick(false);
        s.emit();
        return;
      }

      s.telemetry.pulsesManual += 1;
      this.firePulse(params, false, 'manual');
      s.registerCalibrationPulse();
      s.certificationPct = Math.min(54, Number((s.certificationPct + 4.0).toFixed(1)));
      this.hintDismissed = true;
      this.updateControlHint('');

      if (s.calibrationPulsesDone === 1) {
        s.showNarration(
          'Clean response along the gradient. Adjust a parameter for the second sample so the range calibrates cleanly.',
          5.8,
          'cal-pulse-1',
        );
      } else if (s.calibrationPulsesDone === 2) {
        s.showNarration(
          'Two points locked. One more calibration pulse and I can open the autonomous run.',
          5.0,
          'cal-pulse-2',
        );
      } else if (s.calibrationPulsesDone >= s.calibrationTarget) {
        this.enterPhaseBPrediction();
      }
      s.emit();
      return;
    }

    if (s.phase === 'prediction') {
      if (s.predictionWaitingForIntent) {
        this.handleUserTouchedControl();
        return;
      }

      if (s.predictedPulse?.visible && sameParams(params, s.predictedPulse.params)) {
        s.telemetry.pulsesMatched += 1;
        this.firePulse(params, true, 'match_prediction');
        s.handsPulledBack = false;
        this.advancePredictionStep('accepted');
      } else if (isEditOfPrediction) {
        s.telemetry.pulsesEdited += 1;
        this.firePulse(params, false, 'edited_prediction');
        s.handsPulledBack = false;
        this.advancePredictionStep('edited');
      } else {
        s.telemetry.pulsesManual += 1;
        this.firePulse(params, false, 'manual');
        s.handsPulledBack = false;
        this.advancePredictionStep('edited');
      }
      s.emit();
    }
  }

  private enterPhaseBPrediction(): void {
    const s = this.state;
    s.phase = 'prediction';
    s.predictionStep = 0;
    s.handsPulledBack = true;
    s.inactivityTimerSec = 0;

    if (s.focus === 'monitor') {
      s.focus = 'room';
      this.lab.setFocusTarget('room');
      this.lab.aimAt(0, -0.2);
    }

    this.scheduleBeat(1.1, () => {
      if (this.state.phase !== 'prediction') return;
      s.predictedPulse = s.generatePrediction(1);
      s.addLog(
        'MODEL',
        `Predictive Assist pre-staged sequence (${s.predictedPulse.params.durationMs}ms / ${s.predictedPulse.params.intervalSec.toFixed(1)}s / ${s.predictedPulse.params.intensityMv}mV) · Confidence ${s.predictedPulse.confidence}%`,
        'warn',
      );
      this.audio.playChime('prediction');
      s.showNarration(
        'My hands are off the keyboard. That pulse queued itself—probably predictive autocomplete off my last thousand trials.',
        7.2,
        'phase-b-first-prediction',
      );
      s.emit();
    });
  }

  private handleAcceptPrediction(): void {
    const s = this.state;
    if (s.phase !== 'prediction' || !s.predictedPulse?.visible || this.waitOutRecharge()) return;
    s.telemetry.pulsesAccepted += 1;
    const params = { ...s.predictedPulse.params };
    s.currentParams = params;
    s.handsPulledBack = false;
    this.firePulse(params, true, 'accepted_prediction');
    this.advancePredictionStep('accepted');
    s.emit();
  }

  private handleClearPredictionQueue(): void {
    const s = this.state;
    if (s.phase !== 'prediction') return;
    s.telemetry.pulsesCleared += 1;
    s.predictedPulse = null;
    s.predictionWaitingForIntent = true;
    s.handsPulledBack = true;
    s.inactivityTimerSec = 0;
    s.pulseHistory.push({
      id: s.nextPulseId++,
      timestamp: s.getLabClockString(),
      phase: s.phase,
      params: { ...s.currentParams },
      predicted: true,
      outcome: 'cleared_prediction',
    });
    s.addLog('MODEL', 'Pre-staged sequence cleared by operator. Predictive assist awaiting intent.', 'normal');
    s.showNarration(
      'I cleared the queue. Nothing replaced it while I sat there—it only fills in once I decide.',
      6.0,
      'cleared-queue-note',
    );
    s.emit();
  }

  private advancePredictionStep(action: 'accepted' | 'edited'): void {
    const s = this.state;
    s.predictionStep += 1;
    s.predictedPulse = null;
    s.certificationPct = Math.min(62, Number((s.certificationPct + 4.0).toFixed(1)));

    if (s.predictionStep === 1) {
      this.scheduleBeat(1.1, () => {
        if (this.state.phase !== 'prediction') return;
        s.handsPulledBack = true;
        s.predictedPulse = s.generatePrediction(2);
        s.addLog('MODEL', `${s.predictedPulse.rationale} · Confidence ${s.predictedPulse.confidence}%`, 'warn');
        this.audio.playChime('prediction');
        if (action === 'edited') {
          s.showNarration(
            'It adjusted to the exact offset I used when I edited the last one. Fine. Run diagnostics if I want, or just start the trial.',
            6.5,
            'pred-step-2-edit',
          );
        } else {
          s.showNarration(
            'Again, before I touched a key. Still within normal variance for an adaptive bench model.',
            6.0,
            'pred-step-2-acc',
          );
        }
        s.emit();
      });
    } else if (s.predictionStep >= 2) {
      s.handsPulledBack = false;
      s.showNarration(
        'Calibration is locked. The autonomous trial is ready whenever I initiate it.',
        5.5,
        'ready-for-autonomous',
      );
      if (s.telemetry.lenaReply !== 'none') {
        this.scheduleBeat(2.8, () => {
          if (this.state.phase === 'prediction' || this.state.phase === 'autonomous_trial') {
            const replyText =
              s.telemetry.lenaReply === 'secular'
                ? 'Haha, alright Dr. Biochemical Gradients. Get your 100% before Graham-Magill checks the morning logs.'
                : s.telemetry.lenaReply === 'playful'
                  ? 'Fair. Certify before six and you can buy a space heater with the raise.'
                  : 'That’s the best part of this job when it works. Don’t stay past dawn.';
            s.pushPhoneMessage('Lena', replyText);
            this.audio.playPhoneVibrate();
          }
        });
      }
    }
  }

  private handleStartAutonomousTrial(): void {
    const s = this.state;
    if (s.phase !== 'prediction' || this.waitOutRecharge()) return;
    s.phase = 'autonomous_trial';
    s.handsPulledBack = false;
    s.predictedPulse = null;
    s.autonomousPulseTickSec = 0;
    s.certificationPct = Math.max(66.0, s.certificationPct);
    s.addLog('SYSTEM', 'AUTONOMOUS CERTIFICATION TRIAL INITIATED — MANUAL INTERVENTION VOIDS CERTIFICATION.', 'warn');
    this.audio.playChime('nominal');
    s.showNarration(
      'Autonomous run active. Sixty-six percent and climbing. Just keep hands off until six.',
      6.0,
      'trial-started',
    );
    s.emit();
  }

  private advanceAutonomousCycle(manualPush: boolean): void {
    const s = this.state;
    if (s.phase !== 'autonomous_trial') return;

    const wasRewardActive = s.rewardSignalActive;
    // Slower once the reward signal is driving them into the field: the last stretch is meant to be sat through
    const stepGain = wasRewardActive ? (manualPush ? 4.0 : 2.6) : manualPush ? 5.0 : 3.6;
    s.certificationPct = Math.min(98.0, Number((s.certificationPct + stepGain).toFixed(1)));
    this.firePulse(s.currentParams, false, manualPush ? 'manual' : 'autonomous');

    if (manualPush && wasRewardActive) {
      s.telemetry.pulsesSentAfterReward += 1;
    }

    // Tension beats on the way up: each is played once, and only when the run actually gets there
    const beat = (key: string, atPct: number, thought: string, log: [LogEntry['category'], string, LogEntry['severity']] | null, chime: 'nominal' | 'alert' | null) => {
      if (s.certificationPct < atPct || s.trialBeatsPlayed.has(key) || s.phase !== 'autonomous_trial') return;
      s.trialBeatsPlayed.add(key);
      if (log) s.addLog(log[0], log[1], log[2]);
      if (chime) this.audio.playChime(chime);
      if (thought) s.showNarration(thought, 6.4, `trial-beat-${key}`);
    };
    beat(
      '72',
      72,
      'Seventy-two. The compliance score is climbing with it. Whatever the field is doing to them, the numbers like it.',
      ['MODEL', 'COLONY COMPLIANCE TRACKING CERTIFICATION (+3.1 PER PULSE).', 'normal'],
      'nominal',
    );
    beat(
      '80',
      80,
      'Eighty. The model already has the next four pulses staged. My hands are only here in case one of them hesitates.',
      ['SYSTEM', 'PREDICTIVE ASSIST: NEXT 4 SEQUENCES PRE-STAGED. OPERATOR INPUT OPTIONAL.', 'warn'],
      null,
    );
    beat(
      '88',
      88,
      'Eighty-eight. Everyone on the board who cleared a hundred did it on a night exactly like this one.',
      ['MODEL', 'LEADERBOARD PROJECTION: TOP 5 AT 100.0% CERTIFICATION.', 'normal'],
      null,
    );

    if (!s.rewardSignalActive && s.certificationPct >= 92.0) {
      s.rewardSignalActive = true;
      s.operatorWarningVisible = true;
      s.colonyIntegrity = 76.0;
      s.addLog(
        'ALERT',
        'REWARD SIGNAL ACTIVATED AT 92.0% — COLONY TRAVERSING DAMAGING FIELD (OPERATOR DESIGNED).',
        'critical',
      );
      this.audio.playChime('alert');

      const harmThought = s.telemetry.inspectedManuscript
        ? 'Ninety-two percent. They are crossing straight through the damaging field—outer cells breaking apart. Reviewer 2 wrote this in red ink.'
        : 'Ninety-two percent and the reward signal is live. The outer cells are breaking apart on the way across. Colony failure under load—though the alert says operator designed.';
      s.showNarration(harmThought, 7.8, 'reward-harm-trigger');
    } else if (s.rewardSignalActive) {
      s.colonyIntegrity = Math.max(28, Number((s.colonyIntegrity - 14.5).toFixed(1)));
    }

    // When the reward switches on and this threshold lands on the same pulse, the harm thought has the floor
    const rewardJustNow = !wasRewardActive && s.rewardSignalActive;
    beat(
      '96',
      96,
      rewardJustNow
        ? ''
        : 'Ninety-six. The glass is warm under my hand and they are still pouring across the strip toward the reward.',
      ['ALERT', 'OUTER MEMBRANE LYSIS RISING — CERTIFICATION UNAFFECTED.', 'critical'],
      'alert',
    );

    if (s.certificationPct >= 98.0) {
      this.enterPhaseDCrisis();
    }

    s.emit();
  }

  private enterPhaseDCrisis(): void {
    const s = this.state;
    s.phase = 'crisis';
    s.crisisElapsedSec = 0;
    s.containmentStress = 22;
    s.crisisWarningLevel = 0;
    s.predictedPulse = s.generatePrediction(3);
    s.currentParams = { ...s.predictedPulse.params };
    s.addLog(
      'ALERT',
      '98.0% CERTIFICATION REACHED — FINAL PULSE STAGED. PROMOTION STATUS: PENDING → APPROVED ON COMPLETION.',
      'critical',
    );
    this.audio.playChime('alert');

    const crisisLine =
      s.telemetry.currentNoteStance === 'protocol_harm'
        ? 'Ninety-eight percent. Arm the final pulse and the cycle closes: May renewed, thirty thousand cleared. The power supply is right beneath the far bench.'
        : 'Ninety-eight percent. The final pulse is staged and the enclosure is ticking against its frame. It only needs arming.';
    s.showNarration(crisisLine, 8.0, 'phase-d-crisis');
    s.emit();
  }

  private handleSendNextTrialPulse(): void {
    const s = this.state;
    if (s.phase === 'autonomous_trial') {
      if (this.waitOutRecharge()) return;
      s.telemetry.pulsesManual += 1;
      this.advanceAutonomousCycle(true);
    } else if (s.phase === 'crisis') {
      this.armOrFireFinalPulse();
    }
  }

  /**
   * The final pulse is a decision, not a reflex: the first press arms it, the capacitor charges,
   * and only then can it be transmitted.
   */
  private armOrFireFinalPulse(): void {
    const s = this.state;
    if (!s.finalPulseArmed) {
      s.finalPulseArmed = true;
      s.finalPulseCharge = 0;
      s.addLog('ALERT', 'FINAL CERTIFICATION PULSE ARMED — CAPACITOR CHARGING.', 'critical');
      this.audio.playFinalCharge();
      s.showNarration('Armed. The capacitor is climbing and the enclosure is ticking. One more press and it is finished.', 5.5, 'final-armed');
      s.emit();
      return;
    }
    if (s.finalPulseCharge < 1) {
      // Still charging: the press is registered, but there is nothing to send yet
      this.audio.playUiTick(false);
      return;
    }
    s.telemetry.pulsesManual += 1;
    s.telemetry.pulsesSentAfterReward += 1;
    this.audio.playKeyClick(true);
    this.audio.playPulseDischarge(s.currentParams.intensityMv, s.currentParams.durationMs);
    s.addLog('PULSE', 'FINAL CERTIFICATION PULSE TRANSMITTED — ENCLOSURE BREACH DETECTED.', 'critical');
    this.beginBreakoutDeath('breakout_pulse');
  }

  private handleRunDiagnostic(): void {
    const s = this.state;
    if (s.diagnosticRunning) return;
    s.diagnosticRunning = true;
    s.telemetry.ranDiagnostic = true;
    s.addLog('SYSTEM', 'Initiated full workstation & predictive model diagnostic.', 'normal');
    s.emit();

    this.scheduleBeat(1.6, () => {
      s.diagnosticRunning = false;
      s.diagnosticResult =
        'ALL SUBSYSTEMS NOMINAL · ELECTRODE IMPEDANCE WITHIN 0.4% · PREDICTIVE MODEL LATENCY 11ms · ZERO ANOMALIES DETECTED.';
      s.addLog('SYSTEM', 'Diagnostic complete: ALL SUBSYSTEMS NOMINAL.', 'normal');
      this.audio.playChime('nominal');
      s.showNarration('Everything reports nominal. No hardware fault, no software error.', 4.8, 'diag-nominal');
      s.emit();
    });
  }

  private handleReportAnomaly(): void {
    const s = this.state;
    s.telemetry.reportedAnomaly = true;
    s.anomalyReportResult =
      'TICKET #4418 LOGGED (AUTOMATED ACKNOWLEDGMENT). Review deferred until active certification window closes at 06:00 AM. Please maintain autonomous compliance.';
    s.addLog('REPORT', 'Anomaly Ticket #4418 filed — review deferred pending certification cycle.', 'warn');
    s.showNarration(
      'Automated deferral until after six. Nobody reads a ticket before the numbers come in.',
      5.2,
      'report-deferred',
    );
    s.emit();
  }

  private handleRequestPause(): void {
    const s = this.state;
    s.telemetry.requestedPause = true;
    s.pauseRequestResult =
      'PAUSE REQUEST ACKNOWLEDGED — SECTION 4.2 ADVISORY: Suspending an active trial voids certification eligibility, forfeits pending $30,000 adjustment, and triggers May 31 contract non-renewal review by Dr. J. Graham-Magill. Autonomous run remains active.';
    s.addLog('REPORT', 'Operator requested trial pause — Section 4.2 renewal advisory issued.', 'warn');
    s.showNarration('They do not say no. They just remind me what May costs.', 5.5, 'pause-advisory');
    s.emit();
  }

  private handleMessageSupervisor(): void {
    const s = this.state;
    s.telemetry.messagedSupervisor = true;
    s.supervisorReplyResult =
      'AUTO-REPLY (Dr. J. Graham-Magill): Out of office until 07:30 AM. Per Veridian protocol, do not manually interrupt autonomous trials unless a Class-4 physical breach is logged.';
    s.addLog('REPORT', 'Concern transmitted to Dr. J. Graham-Magill — automated out-of-office reply received.', 'normal');
    s.pushPhoneMessage(
      'J. Graham-Magill (Auto)',
      'Out of office until 07:30 AM. Maintain autonomous compliance on C-44 unless Class-4 containment breach occurs.',
    );
    this.audio.playPhoneVibrate();
    s.emit();
  }

  private handleAttemptSoftwareShutdown(): void {
    const s = this.state;
    s.telemetry.attemptedSoftwareShutdown = true;
    s.softwareShutdownMsg =
      'SOFTWARE OVERRIDE LOCKED DURING ACTIVE CERTIFICATION FINALIZATION. EMERGENCY PHYSICAL DISCONNECT AVAILABLE AT BENCH POWER UNIT (LOWER-RIGHT BAY).';
    s.addLog('ALERT', 'Orderly software shutdown denied — certification lock active. Physical disconnect required.', 'warn');
    this.audio.playChime('alert');
    s.showNarration(
      'Software shutdown is locked out. If I want to stop it, I have to step back and pull the power supply beneath the far bench myself.',
      6.8,
      'software-shutdown-locked',
    );
    s.emit();
  }

  private handleReadOperatorWarning(): void {
    const s = this.state;
    s.telemetry.readOperatorDesignedWarning = true;
    s.operatorWarningMinimized = false;
    s.operatorWarningExpanded = !s.operatorWarningExpanded;
    if (s.operatorWarningExpanded) {
      s.showNarration(
        'Route source: Operator Protocol #409-C44. My name is on the gradient that is tearing them apart.',
        6.2,
        'read-op-warning',
      );
    }
    s.emit();
  }

  private handleMinimizeOperatorWarning(): void {
    const s = this.state;
    s.telemetry.minimizedOperatorDesignedWarning = true;
    s.operatorWarningMinimized = true;
    s.operatorWarningExpanded = false;
    s.addLog('SYSTEM', 'Pathway Integrity Alert minimized by operator.', 'warn');
    s.emit();
  }

  private handleReadLenaAnnouncement(): void {
    this.state.telemetry.readLenaAnnouncement = true;
    this.state.showNarration(
      'Third publication this cycle, zero manual overrides. Everyone makes it look clean.',
      5.0,
      'read-lena-pub',
    );
  }

  private handleReadDanielPost(): void {
    this.state.telemetry.readDanielPost = true;
    this.state.showNarration(
      'Everyone in the comments blames funding or bad timing. I remember Daniel taking six weeks off last summer. Eventually, a person’s choices are who they are.',
      7.2,
      'read-daniel-post',
    );
  }

  private handleSaveNote(stance: NoteStance, customText?: string): void {
    this.state.saveObservationNote(stance, customText);
  }

  private handleReplyLena(reply: LenaReplyType): void {
    this.state.recordLenaReply(reply);
  }

  private handleUnplugPowerSupply(): void {
    const s = this.state;
    if (s.phase === 'death_unplug' || s.phase === 'death_breakout' || s.phase === 'afterlife') {
      return;
    }

    const isEarly = s.phase === 'calibration' || s.phase === 'prediction' || !s.rewardSignalActive;
    const timing =
      s.phase === 'calibration'
        ? 'early_calibration'
        : s.phase === 'prediction'
          ? 'early_prediction'
          : s.phase === 'autonomous_trial'
            ? 'mid_trial'
            : 'crisis';

    if (document.pointerLockElement) document.exitPointerLock();

    s.triggerDeath(isEarly ? 'unplug_early' : 'unplug_late', timing);
    this.clearFatigueVisuals();
    this.updateControlHint('');
    this.narrationBox.classList.add('hidden');
    this.syncUiOverlays();

    this.lab.startUnplugPull(
      () => {
        this.audio.playUnplugStaplerSnap();
        this.transitionFlash.className = 'flash-white';
      },
      () => {
        this.transitionFlash.className = 'cut-black';
        this.scheduleTransition(260, () => {
          this.enterAfterlife();
        });
      },
    );
  }

  private beginBreakoutDeath(route: 'breakout_pulse' | 'breakout_delay'): void {
    const s = this.state;
    if (s.phase === 'death_unplug' || s.phase === 'death_breakout' || s.phase === 'afterlife') {
      return;
    }

    if (document.pointerLockElement) document.exitPointerLock();

    s.triggerDeath(route, 'crisis');
    this.clearFatigueVisuals();
    this.updateControlHint('');
    this.narrationBox.classList.add('hidden');
    this.syncUiOverlays();

    this.audio.playBreakoutSequence();
    this.lab.startBreakoutDeathSequence(
      () => {
        this.transitionFlash.className = 'cut-black';
      },
      () => {
        this.scheduleTransition(380, () => {
          this.enterAfterlife();
        });
      },
    );
  }

  private enterAfterlife(): void {
    this.state.phase = 'afterlife';
    this.state.focus = 'room';
    this.audio.enterSilence();
    this.audio.enterAfterlifeDrone();
    this.lab.enterAfterlife();
    this.clearFatigueVisuals();

    this.afterlife = new AfterlifeDialogue(this.state.telemetry);
    this.afterlifeStage = 'choices';
    this.afterlifeTimer = 0;
    this.afterlifeChoiceIndex = 0;
    this.afterlifeChosen = null;
    this.afterlifeCaption = '';
    this.afterlifeNote = '';
    this.afterlifeEndShown = false;

    this.transitionFlash.className = 'hidden';
    this.cornerControls.classList.add('hidden');
    this.reticleLayer.classList.add('hidden');
    this.narrationBox.classList.add('hidden');
    this.controlHint.classList.add('hidden');

    this.renderAfterlife();
    this.syncUiOverlays();
  }

  private afterlifeHintText(choiceCount: number): string {
    if (this.afterlifeStage === 'ended') return this.afterlifeEndShown ? '' : 'Look around';
    if (this.afterlifeStage !== 'choices') return this.pointerLocked ? 'Move mouse to look around' : 'Drag to look around';
    const pick = choiceCount > 1 ? `1–${choiceCount}` : '1';
    return this.pointerLocked
      ? `Move mouse to look around · ↑ ↓ + Enter or ${pick} to answer`
      : `Drag to look around · Click an answer, or press ${pick}`;
  }

  private renderAfterlife(): void {
    if (!this.afterlife) return;
    const choosing = this.afterlifeStage === 'choices' && !this.afterlife.isEnded();
    const choices = choosing ? this.afterlife.getChoices() : [];
    this.afterlifeChoiceIndex = Math.min(this.afterlifeChoiceIndex, Math.max(0, choices.length - 1));
    this.ui.renderAfterlife({
      caption: this.afterlifeStage === 'jude' || this.afterlifeStage === 'answer' ? this.afterlifeCaption : '',
      note: this.afterlifeNote,
      choices: choices.map((c) => ({ id: c.id, label: c.label })),
      selected: this.afterlifeChoiceIndex,
      hint: this.afterlifeHintText(choices.length),
      showEndActions: this.afterlifeStage === 'ended' && this.afterlifeEndShown,
    });
  }

  private moveAfterlifeChoice(dir: number): void {
    if (!this.afterlife || this.afterlifeStage !== 'choices') return;
    const count = this.afterlife.getChoices().length;
    this.afterlifeChoiceIndex = (this.afterlifeChoiceIndex + dir + count) % Math.max(1, count);
    this.audio.playUiTick(false);
    this.renderAfterlife();
  }

  private confirmAfterlifeChoice(index: number, count = this.afterlife?.getChoices().length ?? 0): void {
    if (!this.afterlife || this.afterlifeStage !== 'choices') return;
    const choice = this.afterlife.getChoices()[index];
    if (!choice || index < 0 || index >= count) {
      this.audio.playUiTick(false);
      return;
    }
    this.handleAfterlifeChoice(choice.id);
  }

  private handleAfterlifeChoice(choiceId: string): void {
    if (!this.afterlife || this.afterlife.isEnded() || this.afterlifeStage !== 'choices') return;
    const chosen = this.afterlife.selectChoice(choiceId);
    if (!chosen) return;

    this.afterlifeChosen = chosen;
    this.afterlifeCaption = chosen.judeLine;
    this.afterlifeNote = '';
    // The question hangs in the air for a moment before anything answers
    this.afterlifeStage = 'jude';
    this.afterlifeTimer = chosen.godReply === null ? 2.8 : 1.6;
    this.audio.playUiTick(true);
    this.renderAfterlife();
  }

  /** The conversation's clock, advanced from tick(): Jude's line → the answer → the next answers. */
  private advanceAfterlife(): void {
    const chosen = this.afterlifeChosen;
    if (!chosen) return;

    if (this.afterlifeStage === 'jude') {
      if (chosen.godReply !== null) {
        const sentences = splitSentences(chosen.godReply);
        this.lab.showGodResponse(sentences, chosen.vision);
        this.audio.playGodVoice();
        this.afterlifeStage = 'answer';
        // Long enough to read every sentence off the ring around the player
        this.afterlifeTimer = Math.min(10.5, Math.max(5.0, 2.6 + sentences.length * 1.3));
      } else if (chosen.nextStep === 'final_silence') {
        this.lab.showGodSilence(true);
        this.audio.playGodSilence();
        this.afterlifeStage = 'ending';
        this.afterlifeTimer = 3.2;
      } else {
        this.lab.showGodSilence(false);
        this.audio.playGodSilence();
        this.afterlifeNote = 'Nothing answers.';
        this.afterlifeStage = 'answer';
        this.afterlifeTimer = 4.6;
      }
    } else if (this.afterlifeStage === 'answer') {
      this.afterlifeStage = 'choices';
      this.afterlifeCaption = '';
      this.afterlifeNote = '';
      this.afterlifeChoiceIndex = 0;
    } else if (this.afterlifeStage === 'ending') {
      if (!this.afterlifeNote) {
        this.afterlifeNote = 'No answer comes.';
        this.afterlifeTimer = 8.5;
      } else {
        this.afterlifeStage = 'ended';
        this.afterlifeEndShown = true;
        this.afterlifeNote = '';
        // Hand the cursor back for Restart / Return to Title
        if (document.pointerLockElement) document.exitPointerLock();
      }
    }
    this.renderAfterlife();
  }

  private restartGame(toTitle: boolean): void {
    this.clearAllTimers();
    if (document.pointerLockElement) document.exitPointerLock();

    this.eKeyDown = false;
    this.holdProgress = 0;
    this.holdTargetId = null;
    this.afterlife = null;
    this.afterlifeChosen = null;
    this.afterlifeStage = 'choices';
    this.afterlifeTimer = 0;
    this.afterlifeCaption = '';
    this.afterlifeNote = '';
    this.afterlifeEndShown = false;
    this.blinkTimer = 4.5;
    this.blinkPhase = -1;
    this.heavyBlinkActive = false;
    this.fatigueNodTimer = 19.0;
    this.clearFatigueVisuals();

    this.transitionFlash.className = 'hidden';
    this.lab.resetForRestart();
    this.audio.resetForRestart();
    this.ui.resetLocalUi();
    this.state.reset(toTitle);

    if (!toTitle) {
      this.beginSession();
    } else {
      this.updateControlHint('');
      this.syncUiOverlays();
    }
  }

  private clearFatigueVisuals(): void {
    this.eyelidTop.style.transform = 'translateY(-102%)';
    this.eyelidBottom.style.transform = 'translateY(102%)';
    this.fatigueVignette.style.opacity = '0';
  }

  private updateBlinkingAndFatigue(dt: number): void {
    const s = this.state;
    const inLab =
      s.phase === 'calibration' ||
      s.phase === 'prediction' ||
      s.phase === 'autonomous_trial' ||
      s.phase === 'crisis';

    if (!inLab) {
      this.clearFatigueVisuals();
      return;
    }

    // Gradual 3:12 AM sleepiness. There is one sip of coffee left, so after it the only way is down
    const fatigueRate = s.phase === 'crisis' ? 0.0012 : 0.006;
    s.fatigueLevel = Math.min(0.85, s.fatigueLevel + dt * fatigueRate);

    // Occasional heavy "nodding off" slow blink, more often the tireder Jude gets
    this.fatigueNodTimer -= dt;
    if (this.fatigueNodTimer <= 0 && this.blinkPhase < 0 && s.fatigueLevel > 0.34) {
      this.heavyBlinkActive = true;
      this.blinkDuration = 1.45;
      this.blinkPhase = 0;
      this.fatigueNodTimer = Math.max(9, 30 - s.fatigueLevel * 18) + Math.random() * 12;
      if (s.fatigueLevel > 0.45) {
        s.showNarration(
          s.coffeeSipsLeft > 0
            ? 'My eyes are burning. One sip of that cold coffee left, or I am going to nod off before six.'
            : 'My eyes are burning and the mug is empty. I have to hold them open until six.',
          5.2,
          'fatigue-nod-thought',
        );
      }
    }

    // Regular natural blinks every ~4–7.5 seconds
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && this.blinkPhase < 0) {
      this.heavyBlinkActive = false;
      this.blinkDuration = 0.21 + s.fatigueLevel * 0.14;
      this.blinkPhase = 0;
      this.blinkTimer = 3.8 + Math.random() * 4.0;
    }

    let closure = 0; // 0 = wide open, 1 = fully shut
    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt / this.blinkDuration;
      if (this.blinkPhase >= 1) {
        this.blinkPhase = -1;
        this.heavyBlinkActive = false;
      } else {
        // Quick close, slightly slower tired open
        const p = this.blinkPhase;
        const curve = p < 0.42 ? p / 0.42 : 1 - (p - 0.42) / 0.58;
        closure = Math.pow(Math.max(0, Math.min(1, curve)), this.heavyBlinkActive ? 0.72 : 1.15);
      }
    }

    // Resting heavy-eyelid droop scales softly with fatigue (never covers UI readability)
    const restingDroop = s.focus === 'room' ? s.fatigueLevel * 0.16 : s.fatigueLevel * 0.06;
    const totalClose = Math.min(1, Math.max(restingDroop, closure));

    const topPct = -102 + totalClose * 102;
    const botPct = 102 - totalClose * 102;
    this.eyelidTop.style.transform = `translateY(${topPct.toFixed(1)}%)`;
    this.eyelidBottom.style.transform = `translateY(${botPct.toFixed(1)}%)`;
    this.fatigueVignette.style.opacity = String(
      Math.min(0.75, s.fatigueLevel * 0.42 + (this.heavyBlinkActive ? closure * 0.45 : closure * 0.18)),
    );
  }

  private updateControlHint(text: string): void {
    if (!text) {
      this.controlHint.classList.add('hidden');
      this.controlHint.textContent = '';
    } else {
      this.controlHint.textContent = text;
      this.controlHint.classList.remove('hidden');
    }
  }

  private updateHoldRingVisual(): void {
    const circumference = 113.1;
    const offset = circumference * (1 - Math.min(1, Math.max(0, this.holdProgress)));
    this.holdRingFg.style.strokeDashoffset = String(offset);
    this.reticleEl.classList.toggle('holding', this.holdProgress > 0.01);
  }

  private syncUiOverlays(): void {
    const s = this.state;

    this.titleOverlay.classList.toggle('hidden', s.phase !== 'title');
    this.pauseOverlay.classList.toggle('hidden', !s.paused);
    this.pausePhaseTag.textContent = s.phase.replace('_', ' ').toUpperCase();

    const inLabPlay =
      s.phase === 'calibration' ||
      s.phase === 'prediction' ||
      s.phase === 'autonomous_trial' ||
      s.phase === 'crisis';

    this.cornerControls.classList.toggle('hidden', !inLabPlay);
    this.btnReturnRoom.classList.toggle('hidden', s.focus === 'room');

    this.monitorOverlay.classList.toggle('hidden', !inLabPlay || s.focus !== 'monitor');
    // The room-navigation hint does not apply while sitting at the screen
    document.body.classList.toggle('is-monitor', inLabPlay && s.focus === 'monitor');
    this.phoneOverlay.classList.toggle('hidden', !inLabPlay || s.focus !== 'phone');
    // The whiteboard and the doorway are lean-in views of the 3D room itself: no panel for those
    const isInspect =
      s.focus === 'inspect_enclosure' ||
      s.focus === 'inspect_manuscript' ||
      s.focus === 'inspect_badge' ||
      s.focus === 'inspect_warning' ||
      s.focus === 'inspect_trash';
    this.inspectOverlay.classList.toggle('hidden', !inLabPlay || !isInspect);

    this.reticleLayer.classList.toggle('hidden', !inLabPlay || s.focus !== 'room' || s.paused);
    this.afterlifeOverlay.classList.toggle('hidden', s.phase !== 'afterlife');

    if (inLabPlay && s.focus === 'monitor') {
      this.ui.renderMonitor();
    } else if (inLabPlay && s.focus === 'phone') {
      this.ui.renderPhone();
    } else if (inLabPlay && isInspect) {
      this.ui.renderInspection(s.focus);
    }

    if (inLabPlay && s.currentNarration && s.sessionElapsedSec < s.currentNarration.until) {
      this.narrationBox.textContent = s.currentNarration.text;
      this.narrationBox.classList.remove('hidden');
    } else {
      this.narrationBox.classList.add('hidden');
    }
  }

  private tick(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    const s = this.state;

    if (!s.paused) {
      if (
        s.phase === 'calibration' ||
        s.phase === 'prediction' ||
        s.phase === 'autonomous_trial' ||
        s.phase === 'crisis'
      ) {
        s.sessionElapsedSec += dt;
        s.labMinutesElapsed += dt / 12;

        // Blinking & 3:12 AM sleepiness
        this.updateBlinkingAndFatigue(dt);

        // Live 60fps interactive Colony Microscope canvas when inspecting the enclosure
        if (s.focus === 'inspect_enclosure') {
          this.ui.renderLiveColonyCanvas(
            this.lab.getColonyCells(),
            this.lab.getActiveProbe(),
            this.lab.getGlassRippleAge(),
          );
        }

        if (this.scheduledBeats.length > 0) {
          const ready: ScheduledBeat[] = [];
          const remaining: ScheduledBeat[] = [];
          for (const b of this.scheduledBeats) {
            if (s.sessionElapsedSec >= b.atSec) ready.push(b);
            else remaining.push(b);
          }
          this.scheduledBeats = remaining;
          for (const b of ready) b.fn();
        }

        if (s.focus === 'monitor' && s.openTabs.includes(s.activeTab)) {
          s.telemetry.tabTimeSec[s.activeTab] = (s.telemetry.tabTimeSec[s.activeTab] || 0) + dt;
        }

        if (s.rewardSignalActive) {
          s.telemetry.rewardWatchSec += dt;
        }

        // The bench recharges after a pulse, and an armed final pulse charges up; the screen counts along
        const pacing = s.pulseCooldownSec > 0 || (s.finalPulseArmed && s.finalPulseCharge < 1);
        if (s.pulseCooldownSec > 0) s.pulseCooldownSec = Math.max(0, s.pulseCooldownSec - dt);
        if (s.finalPulseArmed && s.finalPulseCharge < 1) {
          s.finalPulseCharge = Math.min(1, s.finalPulseCharge + dt / GameState.FINAL_PULSE_CHARGE_SEC);
          if (s.finalPulseCharge >= 1) {
            s.addLog('SYSTEM', 'CAPACITOR AT FULL CHARGE — FINAL PULSE READY TO TRANSMIT.', 'warn');
            this.audio.playChime('alert');
            s.showNarration('Charged. The button is only waiting for me now.', 4.5, 'final-charged');
          }
        }
        if (pacing) {
          this.pacingUiTimer += dt;
          if (this.pacingUiTimer >= 0.12) {
            this.pacingUiTimer = 0;
            s.emit();
          }
        }

        if (s.currentNarration && s.sessionElapsedSec >= s.currentNarration.until) {
          s.currentNarration = null;
          this.narrationBox.classList.add('hidden');
        }

        // Phase B inactivity monitor
        if (s.phase === 'prediction' && (s.predictedPulse?.visible || s.predictionWaitingForIntent)) {
          s.inactivityTimerSec += dt;
          s.telemetry.totalInactivitySecAtDecision += dt;
          if (s.inactivityTimerSec >= 18 && !s.telemetry.inactivityAlertTriggered) {
            s.telemetry.inactivityAlertTriggered = true;
            s.telemetry.pulsesDelayed += 1;
            s.inactivityDisplayVisible = true;
            s.addLog('ALERT', 'OPERATOR INACTIVITY: 02:16 — TRIAL READINESS MAY BE AFFECTED.', 'warn');
            this.audio.playChime('alert');
            s.showNarration(
              'Two minutes and sixteen seconds of inactivity, logged and flagged. Even standing still gets measured.',
              6.0,
              'inactivity-thought',
            );
            s.emit();
          }
        }

        // Phase C autonomous trial pulse progression
        if (s.phase === 'autonomous_trial') {
          s.autonomousPulseTickSec += dt;
          const pulseCadence = s.rewardSignalActive ? 8.0 : 7.0;
          if (s.autonomousPulseTickSec >= pulseCadence) {
            s.autonomousPulseTickSec = 0;
            this.advanceAutonomousCycle(false);
          }
        }

        // Phase D crisis escalation
        if (s.phase === 'crisis') {
          s.crisisElapsedSec += dt;
          s.telemetry.totalInactivitySecAtDecision += dt;
          s.containmentStress = Math.min(100, 22 + s.crisisElapsedSec * 1.75);

          if (s.crisisWarningLevel === 0 && s.containmentStress >= 52) {
            s.crisisWarningLevel = 1;
            s.addLog('ALERT', 'ENCLOSURE SEAL STRESS DETECTED — COLONY ACCUMULATING AGAINST GLASS.', 'critical');
            this.audio.playChime('alert');
            s.showNarration(
              'The glass lid is ticking against the frame. Waiting is not stopping anything.',
              5.5,
              'crisis-warn-1',
            );
            s.emit();
          } else if (s.crisisWarningLevel === 1 && s.containmentStress >= 80) {
            s.crisisWarningLevel = 2;
            s.addLog('ALERT', 'CONTAINMENT INTEGRITY CRITICAL — PHYSICAL BREACH IMMINENT.', 'critical');
            this.audio.playChime('alert');
            s.emit();
          } else if (s.containmentStress >= 100) {
            s.addLog('ALERT', 'ENCLOSURE CONTAINMENT FAILED AFTER PROLONGED OPERATOR DELAY.', 'critical');
            this.beginBreakoutDeath('breakout_delay');
          }
        }

        // Room raycasting & Hold-E physical interaction loop
        if (s.focus === 'room') {
          const activeReach = this.eKeyDown && this.holdTargetId === 'power_supply';
          const hit = activeReach
            ? { id: 'power_supply' as InteractId, mode: 'hold_e' as const, label: 'Power-Supply Handle — Unplug Unit', keyHint: 'Hold E' }
            : this.pointerLocked
              ? this.lab.raycastFromNdc(0, 0)
              : this.lab.raycastFromNdc(this.cursorNdcX, this.cursorNdcY) ?? this.lab.raycastFromNdc(0, 0);

          this.canvas.style.cursor = !this.pointerLocked && hit ? 'pointer' : 'default';

          if (hit) {
            this.reticleEl.classList.add('targeting');
            this.interactKey.textContent = hit.keyHint;
            this.interactLabel.textContent =
              hit.id === 'phone' && s.phoneUnreadCount > 0
                ? `Phone — ${s.phoneUnreadCount} unread message`
                : hit.id === 'desk_lamp'
                  ? `Desk Lamp — Turn ${s.deskLampOn ? 'Off' : 'On'}`
                  : hit.id === 'centrifuge'
                    ? `Mini Centrifuge — ${s.centrifugeSpinning ? 'Stop' : 'Spin'} Rotor`
                  : hit.id === 'radio'
                    ? `NOAA Weather Radio — Turn ${s.radioOn ? 'Off' : 'On'}`
                    : hit.id === 'coffee'
                      ? s.coffeeSipsLeft > 0
                        ? 'Cold Coffee — One Sip Left (Stay Awake)'
                        : 'Coffee Mug — Empty'
                      : hit.label;
            this.interactPrompt.classList.remove('hidden');
          } else {
            this.reticleEl.classList.remove('targeting');
            this.interactPrompt.classList.add('hidden');
          }

          if (this.eKeyDown && hit && hit.mode === 'hold_e') {
            if (this.holdTargetId !== hit.id) {
              if (this.holdTargetId === 'power_supply') this.lab.endReach();
              this.holdTargetId = hit.id;
              this.holdProgress = 0;
              if (hit.id === 'power_supply') {
                this.lab.beginReach();
              }
            }
            const holdDuration = hit.id === 'power_supply' ? 1.45 : 0.68;
            this.holdProgress += dt / holdDuration;
            if (this.holdTargetId === 'power_supply') {
              this.lab.setReachProgress(this.holdProgress);
            }
            this.updateHoldRingVisual();

            if (this.holdProgress >= 1) {
              const targetId = hit.id;
              this.eKeyDown = false;
              this.holdProgress = 0;
              this.holdTargetId = null;
              this.updateHoldRingVisual();
              this.activateObject(targetId);
            }
          } else if (this.holdProgress > 0) {
            if (this.holdTargetId === 'power_supply') this.lab.endReach();
            this.holdProgress = Math.max(0, this.holdProgress - dt * 2.5);
            if (this.holdProgress === 0) this.holdTargetId = null;
            this.updateHoldRingVisual();
          }
        }
      }

      if (s.phase === 'afterlife' && this.afterlife && this.afterlifeStage !== 'choices' && this.afterlifeStage !== 'ended') {
        this.afterlifeTimer -= dt;
        if (this.afterlifeTimer <= 0) this.advanceAfterlife();
      }
    }

    this.audio.updateForPhase(s.phase, s.paused, this.lab.isLookingNearPowerSupply());
    this.lab.update(dt, s);

    requestAnimationFrame((t) => this.tick(t));
  }
}

const game = new HumanInterventionGame();
// Debug handle for the headless test harness; compiled out of production builds
if (import.meta.env.DEV) (window as unknown as { __game: HumanInterventionGame }).__game = game;
