import { GameState, sameParams } from '../state/GameState';
import { FocusMode, LenaReplyType, MonitorTabId, NoteStance, PhoneAppId, PulseParams } from '../types';
import { ColonyCellView } from '../scene/LabScene';
import { LabBrowser } from './LabBrowser';

export interface WorkstationCallbacks {
  onSendManualOrEditedPulse: (params: PulseParams, isEditOfPrediction: boolean) => void;
  onAcceptPrediction: () => void;
  onClearPredictionQueue: () => void;
  onStartAutonomousTrial: () => void;
  onSendNextTrialPulse: () => void;
  onRunDiagnostic: () => void;
  onReportAnomaly: () => void;
  onRequestPause: () => void;
  onMessageSupervisor: () => void;
  onAttemptSoftwareShutdown: () => void;
  onReadOperatorWarning: () => void;
  onMinimizeOperatorWarning: () => void;
  onReadLenaAnnouncement: () => void;
  onReadDanielPost: () => void;
  onSaveNote: (stance: NoteStance, customText?: string) => void;
  onReplyLena: (reply: LenaReplyType) => void;
  onColonyProbe: (nx: number, ny: number, repel: boolean) => void;
  onColonyTapGlass: () => void;
  onCloseOverlay: () => void;
  onUserTouchedControl: () => void;
  onUiClickSound: () => void;
  onAfterlifeChoice: (choiceId: string) => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class WorkstationUI {
  private monitorRoot: HTMLElement;
  private phoneRoot: HTMLElement;
  private phoneClock: HTMLElement;
  private inspectTitle: HTMLElement;
  private inspectBody: HTMLElement;
  private openedMailId: string | null = 'mail-boss';

  constructor(private state: GameState, private cb: WorkstationCallbacks) {
    this.monitorRoot = document.getElementById('monitor-screen-root')!;
    this.phoneRoot = document.getElementById('phone-screen-root')!;
    this.phoneClock = document.getElementById('phone-clock')!;
    this.bezelTelemetry = document.getElementById('bezel-telemetry')!;
    this.inspectTitle = document.getElementById('inspect-title')!;
    this.inspectBody = document.getElementById('inspect-body')!;
    this.afterlifeCaption = document.getElementById('afterlife-caption')!;
    this.afterlifeChoices = document.getElementById('afterlife-choices')!;
    this.afterlifeHint = document.getElementById('afterlife-hint')!;
    this.afterlifeEndActions = document.getElementById('afterlife-end-actions')!;

    this.browser = new LabBrowser(this.state, this.monitorRoot, {
      onUiClickSound: () => this.cb.onUiClickSound(),
      onStepBack: () => this.cb.onCloseOverlay(),
    });

    this.bindStaticOverlayControls();
    this.bindMonitorDelegation();
    this.bindPhoneDelegation();
    this.bindInspectDelegation();
  }

  resetLocalUi(): void {
    this.browser.reset();
    this.openedMailId = 'mail-boss';
    this.colonyMode = '400x';
    this.colonyTool = 'attract';
    this.colonyDragging = false;
    this.colonyCanvasEl = null;
    this.colonyMetaEl = null;
    this.afterlifeCaption.textContent = '';
    this.afterlifeCaption.classList.remove('is-shown', 'is-note');
    this.afterlifeChoices.innerHTML = '';
    this.afterlifeHint.textContent = '';
    this.afterlifeEndActions.classList.add('hidden');
  }

  private bindStaticOverlayControls(): void {
    document.getElementById('btn-close-monitor')?.addEventListener('click', () => {
      this.cb.onUiClickSound();
      this.cb.onCloseOverlay();
    });
    document.getElementById('btn-close-phone')?.addEventListener('click', () => {
      this.cb.onUiClickSound();
      this.cb.onCloseOverlay();
    });
    document.getElementById('btn-close-inspect')?.addEventListener('click', () => {
      this.cb.onUiClickSound();
      this.cb.onCloseOverlay();
    });
    document.getElementById('btn-afterlife-restart')?.addEventListener('click', () => {
      this.cb.onRestart();
    });
    document.getElementById('btn-afterlife-title')?.addEventListener('click', () => {
      this.cb.onReturnToTitle();
    });
  }
}
