import { GameState, sameParams } from '../state/GameState';
import { FocusMode, LenaReplyType, MonitorTabId, NoteStance, PhoneAppId, PulseParams } from '../types';
/** What the afterlife overlay should show; God's lines are not in it — they are in the world. */
export interface AfterlifeView {
  /** Jude's line as a subtitle. */
  caption: string;
  /** Quiet stage direction shown in place of the subtitle ("Nothing answers."). */
  note: string;
  choices: { id: string; label: string }[];
  /** Index of the answer the arrow keys / Enter will pick. */
  selected: number;
  /** One line under the answers. */
  hint: string;
  showEndActions: boolean;
}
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

interface SocialPost {
  id: string;
  name: string;
  handle: string;
  time: string;
  verified?: boolean;
  body: string;
  replyNote?: string;
  likes: number;
  replies: number;
  isDaniel?: boolean;
  isLena?: boolean;
}

const SOCIAL_POSTS: SocialPost[] = [
  {
    id: 'post-lena',
    name: 'Lena Park, PhD',
    handle: '@lenapark_lab',
    time: '4h',
    body: 'Still feels unreal — our autonomous microbial array paper was accepted in Nature Bio-Automation! Zero manual overrides across the entire certification cycle.',
    replyNote: 'Dr. J. Graham-Magill (@jgraham_magill): “99.4% model alignment. Exactly the standard we expect for Cycle 05/31.”',
    likes: 47,
    replies: 12,
    isLena: true,
  },
  {
    id: 'post-daniel',
    name: 'Daniel Reyes',
    handle: '@danielreyes_bio',
    time: '2d',
    body: 'Stepping away from bench research after five years. My certification window closed before C-41 stabilized and I do not have another Seattle winter left in me to start over.',
    replyNote: 'S. Chen: “Brutal timing — grant cuts wrecked 4A.” · M. Okafor: “Bad luck on the cycle, Dan.”',
    likes: 31,
    replies: 18,
    isDaniel: true,
  },
  {
    id: 'post-veridian',
    name: 'Veridian Bio-Automation',
    handle: '@veridian_bio',
    time: '6h',
    verified: true,
    body: 'Human hesitation introduces noise. Autonomous certification replaces subjective evaluation with verifiable performance yield. OBJECTIVE SYSTEMS. FAIRER OUTCOMES.',
    likes: 112,
    replies: 4,
  },
  {
    id: 'post-seattle-wx',
    name: 'Seattle Night Weather',
    handle: '@seattle_wx_3am',
    time: '18m',
    body: '3:05 AM — Steady rain across South Lake Union & Elliott Bay. 44°F, ceiling 600 ft, Space Needle spire in low mist until dawn.',
    likes: 19,
    replies: 2,
  },
  {
    id: 'post-postdoc',
    name: 'Postdoc Reality',
    handle: '@postdoc_chronicles',
    time: '1h',
    body: 'Nothing quite like drinking three-hour-old cold coffee at 3 a.m. while an algorithm grades whether your rent is paid in May.',
    likes: 284,
    replies: 39,
  },
  {
    id: 'post-grid',
    name: 'SLU Facilities Feed',
    handle: '@slu_grid_ops',
    time: '3h',
    body: 'Substation 4B brief voltage ripple logged near Mercer St. Lab bench UPS units nominal; remember to discharge high-capacitance DC rails before servicing.',
    likes: 6,
    replies: 1,
  },
];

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
  private bezelTelemetry: HTMLElement;
  private inspectTitle: HTMLElement;
  private inspectBody: HTMLElement;
  private afterlifeCaption: HTMLElement;
  private afterlifeChoices: HTMLElement;
  private afterlifeHint: HTMLElement;
  private afterlifeEndActions: HTMLElement;

  private browser: LabBrowser;
  private openedMailId: string | null = 'mail-boss';

  // Interactive colony microscope UI state
  private colonyMode: '400x' | '100x' | 'phase' = '400x';
  private colonyTool: 'attract' | 'repel' = 'attract';
  private colonyDragging = false;
  private colonyCanvasEl: HTMLCanvasElement | null = null;
  private colonyMetaEl: HTMLElement | null = null;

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

  private bindMonitorDelegation(): void {
    this.monitorRoot.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;

      const btn = target.closest('[data-action]') as HTMLElement | null;
      if (!btn) return;
      const action = btn.dataset.action;
      this.cb.onUiClickSound();

      switch (action) {
        case 'select-tab':
        case 'reopen-tab': {
          // Through the browser, so it leaves its new-tab / offline / history page first
          const tab = btn.dataset.tab as MonitorTabId;
          if (tab) this.browser.switchToTab(tab);
          break;
        }
        case 'close-tab': {
          ev.stopPropagation();
          const tab = btn.dataset.tab as MonitorTabId;
          if (tab) this.state.closeTab(tab);
          break;
        }
        case 'send-manual': {
          const isEdit =
            this.state.phase === 'prediction' &&
            Boolean(this.state.predictedPulse?.visible) &&
            !sameParams(this.state.currentParams, this.state.predictedPulse!.params);
          this.cb.onSendManualOrEditedPulse({ ...this.state.currentParams }, isEdit);
          break;
        }
        case 'accept-prediction': {
          this.cb.onAcceptPrediction();
          break;
        }
        case 'clear-prediction': {
          this.cb.onClearPredictionQueue();
          break;
        }
        case 'start-trial': {
          this.cb.onStartAutonomousTrial();
          break;
        }
        case 'send-next-pulse': {
          this.cb.onSendNextTrialPulse();
          break;
        }
        case 'software-shutdown': {
          this.cb.onAttemptSoftwareShutdown();
          break;
        }
        case 'read-op-warning': {
          this.cb.onReadOperatorWarning();
          break;
        }
        case 'minimize-op-warning': {
          this.cb.onMinimizeOperatorWarning();
          break;
        }
        case 'run-diagnostic': {
          this.cb.onRunDiagnostic();
          break;
        }
        case 'report-anomaly': {
          this.cb.onReportAnomaly();
          break;
        }
        case 'request-pause': {
          this.cb.onRequestPause();
          break;
        }
        case 'message-supervisor': {
          this.cb.onMessageSupervisor();
          break;
        }
        case 'toggle-lena-post': {
          if (this.browser.toggleFeedPost('lena')) this.cb.onReadLenaAnnouncement();
          this.renderMonitor();
          break;
        }
        case 'toggle-daniel-post': {
          if (this.browser.toggleFeedPost('daniel')) this.cb.onReadDanielPost();
          this.renderMonitor();
          break;
        }
        case 'note-colony-failure': {
          this.cb.onSaveNote('colony_failure');
          break;
        }
        case 'note-protocol-harm': {
          this.cb.onSaveNote('protocol_harm');
          break;
        }
        case 'note-blank': {
          this.cb.onSaveNote('blank_saved');
          break;
        }
        case 'note-custom-submit': {
          const ta = this.monitorRoot.querySelector('#custom-note-input') as HTMLTextAreaElement | null;
          const text = ta?.value.trim() ?? '';
          this.state.noteDraft = '';
          this.cb.onSaveNote(text ? 'none' : 'blank_saved', text);
          break;
        }
        default:
          break;
      }
    });

    this.monitorRoot.addEventListener('input', (ev) => {
      const target = ev.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (!target) return;

      if (target.id === 'param-duration') {
        this.state.currentParams.durationMs = Number(target.value);
        this.state.calibrationNotice = null;
        this.cb.onUserTouchedControl();
        const out = this.monitorRoot.querySelector('#val-duration');
        if (out) out.textContent = `${this.state.currentParams.durationMs} ms`;
      } else if (target.id === 'param-interval') {
        this.state.currentParams.intervalSec = Number(target.value);
        this.state.calibrationNotice = null;
        this.cb.onUserTouchedControl();
        const out = this.monitorRoot.querySelector('#val-interval');
        if (out) out.textContent = `${this.state.currentParams.intervalSec.toFixed(1)} s`;
      } else if (target.id === 'param-intensity') {
        this.state.currentParams.intensityMv = Number(target.value);
        this.state.calibrationNotice = null;
        this.cb.onUserTouchedControl();
        const out = this.monitorRoot.querySelector('#val-intensity');
        if (out) out.textContent = `${this.state.currentParams.intensityMv} mV`;
      } else if (target.id === 'custom-note-input') {
        this.state.noteDraft = target.value;
      }
    });
  }

  private bindPhoneDelegation(): void {
    this.phoneRoot.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;

      const appBtn = target.closest('[data-phone-app]') as HTMLElement | null;
      if (appBtn) {
        this.cb.onUiClickSound();
        const app = appBtn.dataset.phoneApp as PhoneAppId;
        this.state.phoneApp = app;
        if (app === 'feed' && !this.state.telemetry.readDanielPost) {
          // Scrolling / viewing the social feed exposes Daniel's post too
        }
        this.renderPhone();
        return;
      }

      const likeBtn = target.closest('[data-like-post]') as HTMLElement | null;
      if (likeBtn) {
        this.cb.onUiClickSound();
        const pid = likeBtn.dataset.likePost!;
        const list = this.state.telemetry.likedSocialPosts;
        const idx = list.indexOf(pid);
        if (idx >= 0) list.splice(idx, 1);
        else list.push(pid);
        if (pid === 'post-daniel') this.cb.onReadDanielPost();
        if (pid === 'post-lena') this.cb.onReadLenaAnnouncement();
        this.renderPhone();
        return;
      }

      const postCard = target.closest('[data-read-post]') as HTMLElement | null;
      if (postCard) {
        const pid = postCard.dataset.readPost!;
        if (pid === 'post-daniel') this.cb.onReadDanielPost();
        if (pid === 'post-lena') this.cb.onReadLenaAnnouncement();
        return;
      }

      const mailBtn = target.closest('[data-mail-id]') as HTMLElement | null;
      if (mailBtn) {
        this.cb.onUiClickSound();
        this.openedMailId = mailBtn.dataset.mailId ?? null;
        this.renderPhone();
        return;
      }

      const replyBtn = target.closest('[data-lena-reply]') as HTMLElement | null;
      if (replyBtn) {
        const reply = replyBtn.dataset.lenaReply as LenaReplyType;
        this.cb.onUiClickSound();
        if (reply === 'none') {
          this.cb.onCloseOverlay();
        } else {
          this.cb.onReplyLena(reply);
        }
      }
    });
  }

  private bindInspectDelegation(): void {
    this.inspectBody.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;

      const modeBtn = target.closest('[data-colony-mode]') as HTMLElement | null;
      if (modeBtn) {
        this.cb.onUiClickSound();
        this.colonyMode = (modeBtn.dataset.colonyMode as '400x' | '100x' | 'phase') ?? '400x';
        this.inspectBody.querySelectorAll('[data-colony-mode]').forEach((b) => {
          b.classList.toggle('primary', (b as HTMLElement).dataset.colonyMode === this.colonyMode);
        });
        return;
      }

      const toolBtn = target.closest('[data-colony-tool]') as HTMLElement | null;
      if (toolBtn) {
        this.cb.onUiClickSound();
        this.colonyTool = (toolBtn.dataset.colonyTool as 'attract' | 'repel') ?? 'attract';
        this.inspectBody.querySelectorAll('[data-colony-tool]').forEach((b) => {
          b.classList.toggle('primary', (b as HTMLElement).dataset.colonyTool === this.colonyTool);
        });
        return;
      }

      const tapBtn = target.closest('[data-colony-tap]') as HTMLElement | null;
      if (tapBtn) {
        this.cb.onColonyTapGlass();
      }
    });

    const fireProbeFromEvent = (ev: MouseEvent) => {
      if (!this.colonyCanvasEl) return;
      const rect = this.colonyCanvasEl.getBoundingClientRect();
      const nx = (ev.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (ev.clientY - rect.top) / Math.max(1, rect.height);
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;
      this.cb.onColonyProbe(nx, ny, this.colonyTool === 'repel');
    };

    this.inspectBody.addEventListener('mousedown', (ev) => {
      if (ev.target === this.colonyCanvasEl) {
        this.colonyDragging = true;
        fireProbeFromEvent(ev);
      }
    });
    window.addEventListener('mouseup', () => {
      this.colonyDragging = false;
    });
    this.inspectBody.addEventListener('mousemove', (ev) => {
      if (this.colonyDragging && ev.target === this.colonyCanvasEl) {
        fireProbeFromEvent(ev);
      }
    });
  }

  renderMonitor(): void {
    const s = this.state;
    this.bezelTelemetry.textContent =
      `OPERATOR: J. MERCER (#409) · ${s.getLabClockString()} AM · CERT: ${s.certificationPct.toFixed(1)}% [PENDING] · MANUAL INTERVENTION VOIDS CERTIFICATION`;
    this.browser.render();
  }

  // ── GTA-Style Realistic Multi-App Smartphone ─────────────────────────────────────────

  renderPhone(): void {
    const s = this.state;
    this.phoneClock.textContent = s.getLabClock12h();

    const app = s.phoneApp;
    let bodyHtml = '';

    if (app === 'messages') {
      const messagesHtml = s.phoneMessages
        .map(
          (m) => `
          <div class="phone-msg ${m.sender === 'Jude' ? 'outgoing' : 'incoming'}">
            <div class="phone-msg-meta">${escapeHtml(m.sender)} · ${m.time}</div>
            <div class="phone-msg-bubble">${escapeHtml(m.text)}</div>
          </div>`,
        )
        .join('');

      const replyChoicesHtml =
        s.telemetry.lenaReply === 'none'
          ? `
          <div class="phone-replies">
            <div class="phone-reply-label">Reply to Lena:</div>
            <button class="phone-reply-btn" type="button" data-lena-reply="secular">
              “It’s a microbial colony following biochemical gradients, Lena. Not a creation.”
            </button>
            <button class="phone-reply-btn" type="button" data-lena-reply="playful">
              “If I’m its god, I should at least have a window that doesn’t leak cold air.”
            </button>
            <button class="phone-reply-btn" type="button" data-lena-reply="enthusiastic">
              “Honestly, watching the whole plate organize around a single pulse path is better than anything I have in review.”
            </button>
            <button class="phone-reply-btn subtle" type="button" data-lena-reply="none">
              Leave unread / Put phone down
            </button>
          </div>`
          : `<div class="phone-replied-note muted">Message thread up to date.</div>`;

      bodyHtml = `
        <div class="phone-header">Messages · Lab 4B</div>
        <div class="phone-thread">${messagesHtml}</div>
        ${replyChoicesHtml}
      `;
    } else if (app === 'feed') {
      const postsHtml = SOCIAL_POSTS.map((p) => {
        const liked = s.telemetry.likedSocialPosts.includes(p.id);
        return `
          <article class="social-card" data-read-post="${p.id}">
            <div class="social-head">
              <div class="social-avatar">${escapeHtml(p.name.slice(0, 1))}</div>
              <div class="social-id">
                <div class="social-name">${escapeHtml(p.name)} ${p.verified ? '<span class="social-check">✓</span>' : ''}</div>
                <div class="social-handle">${escapeHtml(p.handle)} · ${p.time}</div>
              </div>
            </div>
            <p class="social-body">${escapeHtml(p.body)}</p>
            ${p.replyNote ? `<div class="social-reply-box">${escapeHtml(p.replyNote)}</div>` : ''}
            <div class="social-actions">
              <button class="social-act-btn ${liked ? 'liked' : ''}" type="button" data-like-post="${p.id}">
                ${liked ? '♥' : '♡'} ${p.likes + (liked ? 1 : 0)}
              </button>
              <span class="social-act-meta">💬 ${p.replies}</span>
            </div>
          </article>
        `;
      }).join('');

      bodyHtml = `
        <div class="phone-header">Pulse Feed · Seattle &amp; BioTech</div>
        <div class="phone-scroll-feed">${postsHtml}</div>
      `;
    } else if (app === 'mail') {
      const mails = [
        {
          id: 'mail-boss',
          from: 'Dr. J. Graham-Magill',
          time: '12:04 AM',
          subject: 'Cycle 05/31 Certification Cutoff (Lab 4B)',
          body: 'Jude — Reminder that C-44 autonomous certification closes strictly at 06:00 AM. Lena’s team cleared 100% with zero manual overrides. Do not intervene unless a Class-4 containment breach occurs. Contract review sits on my desk at 08:00.',
        },
        {
          id: 'mail-hr',
          from: 'Veridian Human Capital',
          time: 'Yesterday',
          subject: 'Contract Renewal & +$30,000 Adjustment [PENDING]',
          body: 'Current postdoctoral fellowship expires May 31. Senior Research Fellow transition and $30,000 compensation adjustment remain PENDING successful autonomous certification. Section 4.2 applies.',
        },
        {
          id: 'mail-fac',
          from: 'SLU Facilities Maintenance',
          time: '6 days ago',
          subject: 'Notice: Lab 4B HV-400 Capacitor Service Overdue',
          body: 'Bleed-resistor inspection on benchtop power supply HV-400 (Lab 4B, lower-right bay) is 14 months past scheduled interval. Unit retains lethal charge under load. Do not service without manual discharge.',
        },
      ];
      const listHtml = mails
        .map((m) => {
          const open = this.openedMailId === m.id;
          return `
            <div class="mail-item ${open ? 'open' : ''}" data-mail-id="${m.id}">
              <div class="mail-item-top">
                <strong>${escapeHtml(m.from)}</strong>
                <span class="muted">${m.time}</span>
              </div>
              <div class="mail-subject">${escapeHtml(m.subject)}</div>
              ${open ? `<p class="mail-body">${escapeHtml(m.body)}</p>` : ''}
            </div>
          `;
        })
        .join('');
      bodyHtml = `
        <div class="phone-header">Veridian Mail (3)</div>
        <div class="phone-scroll-feed">${listHtml}</div>
      `;
    } else {
      const remainingMin = Math.max(0, 6 * 60 - (3 * 60 + 12 + Math.floor(s.labMinutesElapsed)));
      const rh = Math.floor(remainingMin / 60);
      const rm = remainingMin % 60;
      bodyHtml = `
        <div class="phone-header">Deadline Timer · Seattle</div>
        <div class="phone-clock-app">
          <div class="clock-big mono">${s.getLabClock12h()}</div>
          <div class="clock-sub">SEATTLE, WA · 44°F · RAIN</div>
          <div class="clock-card">
            <div class="clock-card-label">TIME UNTIL 06:00 AM CUTOFF</div>
            <div class="clock-countdown mono">${String(rh).padStart(2, '0')}h ${String(rm).padStart(2, '0')}m</div>
            <div class="muted">Certification: ${s.certificationPct.toFixed(1)}% · Status: PENDING</div>
          </div>
          <div class="clock-card">
            <div class="clock-card-label">OPERATOR FATIGUE INDEX</div>
            <div class="clock-countdown mono">${Math.round(s.fatigueLevel * 100)}%</div>
            <div class="muted">${
              s.fatigueLevel > 0.55
                ? s.coffeeSipsLeft > 0
                  ? 'Eyelids heavy — one sip of coffee left.'
                  : 'Eyelids heavy — the mug is empty.'
                : 'Alert enough to hold focus.'
            }</div>
          </div>
        </div>
      `;
    }

    const dockHtml = `
      <div class="phone-dock">
        <button class="dock-btn ${app === 'messages' ? 'active' : ''}" type="button" data-phone-app="messages">Messages</button>
        <button class="dock-btn ${app === 'feed' ? 'active' : ''}" type="button" data-phone-app="feed">Feed</button>
        <button class="dock-btn ${app === 'mail' ? 'active' : ''}" type="button" data-phone-app="mail">Mail</button>
        <button class="dock-btn ${app === 'clock' ? 'active' : ''}" type="button" data-phone-app="clock">Clock</button>
      </div>
    `;

    this.phoneRoot.innerHTML = `<div class="phone-app-body">${bodyHtml}</div>${dockHtml}`;
  }

  // ── Live Interactive Colony Microscope & Physical Inspections ────────────────────────

  renderInspection(mode: FocusMode): void {
    const s = this.state;
    this.colonyCanvasEl = null;
    this.colonyMetaEl = null;

    if (mode === 'inspect_enclosure') {
      this.inspectTitle.textContent = 'Live Optical Microscope — Specimen C-44';
      this.inspectBody.innerHTML = `
        <div class="colony-stage-wrap">
          <canvas id="colony-live-canvas" width="460" height="290"></canvas>
          <div class="colony-controls-row">
            <div class="btn-row">
              <button class="ui-btn small ${this.colonyTool === 'attract' ? 'primary' : ''}" type="button" data-colony-tool="attract">Micro-Probe: Attract</button>
              <button class="ui-btn small ${this.colonyTool === 'repel' ? 'primary' : ''}" type="button" data-colony-tool="repel">Micro-Probe: Repel</button>
              <button class="ui-btn small" type="button" data-colony-tap="1">Tap Glass Enclosure</button>
            </div>
            <div class="btn-row">
              <button class="ui-btn tiny ${this.colonyMode === '400x' ? 'primary' : ''}" type="button" data-colony-mode="400x">400x</button>
              <button class="ui-btn tiny ${this.colonyMode === '100x' ? 'primary' : ''}" type="button" data-colony-mode="100x">100x</button>
              <button class="ui-btn tiny ${this.colonyMode === 'phase' ? 'primary' : ''}" type="button" data-colony-mode="phase">Phase</button>
            </div>
          </div>
          <div id="colony-live-meta" class="colony-meta mono">${this.colonyStatusLine()}</div>
          <p class="colony-caption">${
            s.rewardSignalActive
              ? 'Even when you try to nudge them away with the micro-probe, they surge straight back across the damaging high-potential band toward the reward node—shearing apart at the outer margin.'
              : 'Click or drag across the agar plate to send localized micro-pulses, or tap the glass enclosure to see how fast the colony reorganizes.'
          }</p>
        </div>
      `;
      this.colonyCanvasEl = document.getElementById('colony-live-canvas') as HTMLCanvasElement | null;
      this.colonyMetaEl = document.getElementById('colony-live-meta');
    } else if (mode === 'inspect_manuscript') {
      this.inspectTitle.textContent = 'Returned Manuscript Draft';
      this.inspectBody.innerHTML = `
        <div class="manuscript-preview">
          <div class="ms-stamp">DECISION: MAJOR REVISION / RETURNED</div>
          <h4>Adaptive Potential Fields in Microbial Culture C-44</h4>
          <p class="muted">J. Mercer · Veridian Bio-Automation, Seattle</p>
          <p><strong>Reviewer 2 (red ink margin note):</strong> “The author characterizes non-convergent outer cells as strain failure without addressing whether the reward gradient forces traversal across a destructive threshold. Unclear whether observed compliance reflects adaptation or operator field bias.”</p>
        </div>
      `;
    } else if (mode === 'inspect_badge') {
      this.inspectTitle.textContent = 'Access Badge — Dr. Jude Mercer';
      this.inspectBody.innerHTML = `
        <div class="badge-preview mono">
          <div class="badge-org">VERIDIAN BIO-AUTOMATION · SEATTLE LAB 4B</div>
          <div class="badge-name">JUDE MERCER, Ph.D.</div>
          <div>Postdoctoral Research Fellow · Operator #409</div>
          <div>Supervisor: Dr. J. Graham-Magill</div>
          <div class="badge-exp">CONTRACT EXPIRATION: MAY 31</div>
          <div class="muted">OBJECTIVE SYSTEMS. FAIRER OUTCOMES.</div>
        </div>
      `;
    } else if (mode === 'inspect_warning') {
      this.inspectTitle.textContent = 'Power-Supply Chassis Label';
      this.inspectBody.innerHTML = `
        <div class="warning-preview">
          <div class="warn-sticker-box">
            <div class="warn-sticker-top">CAUTION · HIGH CAPACITANCE</div>
            <div class="warn-sticker-main">DISCHARGE UNIT BEFORE SERVICING</div>
          </div>
          <p class="muted">The adhesive corner is peeling slightly and the yellow ink has faded to grey-ochre under years of bench dust. A loose coil of black power cable rests beside the insulated disconnect handle.</p>
          <p class="muted"><em>Look at the power-supply handle and Hold E to physically unplug the unit.</em></p>
        </div>
      `;
    } else if (mode === 'inspect_trash') {
      this.inspectTitle.textContent = 'Under-Bench Trash Bin';
      this.inspectBody.innerHTML = `
        <p>Three crumpled drafts of your response to Reviewer 2, two cold paper espresso cups from the lobby machine, and a folded apartment lease renewal notice dated May 31.</p>
        <p class="muted">One margin note peeks out from a torn corner: <em>“They are only reacting to the gradient.”</em></p>
      `;
    }
  }

  /** Renders the live 60fps interactive Colony Microscope canvas while inspecting the enclosure. */
  renderLiveColonyCanvas(
    cells: readonly ColonyCellView[],
    probe: { x: number; y: number; age: number } | null,
    rippleAge: number,
  ): void {
    if (!this.colonyCanvasEl) return;
    const ctx = this.colonyCanvasEl.getContext('2d');
    if (!ctx) return;

    const s = this.state;
    const w = this.colonyCanvasEl.width;
    const h = this.colonyCanvasEl.height;

    const isPhase = this.colonyMode === 'phase';
    const zoom = this.colonyMode === '100x' ? 0.78 : 1.12;

    ctx.fillStyle = isPhase ? '#0b1416' : '#10151b';
    ctx.fillRect(0, 0, w, h);

    // Subtle circular dish boundary & grid
    ctx.strokeStyle = isPhase ? 'rgba(110, 175, 165, 0.2)' : 'rgba(140, 164, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.45 * zoom, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w / 2, 12);
    ctx.lineTo(w / 2, h - 12);
    ctx.moveTo(12, h / 2);
    ctx.lineTo(w - 12, h / 2);
    ctx.stroke();

    // Damaging potential strip when trial/reward active
    if (s.phase === 'autonomous_trial' || s.phase === 'crisis') {
      const x1 = w * (0.5 + (0.52 - 0.5) * zoom);
      const bw = w * 0.22 * zoom;
      ctx.fillStyle = s.rewardSignalActive ? 'rgba(196, 78, 60, 0.26)' : 'rgba(166, 114, 72, 0.12)';
      ctx.fillRect(x1, 14, bw, h - 28);
      ctx.strokeStyle = s.rewardSignalActive ? 'rgba(220, 104, 82, 0.7)' : 'rgba(166, 114, 72, 0.35)';
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(x1, 14, bw, h - 28);
      ctx.setLineDash([]);
    }

    // Reward signal node
    if (s.rewardSignalActive) {
      const rx = w * (0.5 + (0.76 - 0.5) * zoom);
      const ry = h * 0.5;
      const rg = ctx.createRadialGradient(rx, ry, 3, rx, ry, 38);
      rg.addColorStop(0, 'rgba(208, 232, 214, 0.7)');
      rg.addColorStop(1, 'rgba(140, 190, 165, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx, ry, 38, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glass tap shockwave ripple
    if (rippleAge < 0.7) {
      const alpha = Math.max(0, 1 - rippleAge / 0.7);
      ctx.strokeStyle = `rgba(190, 218, 240, ${alpha * 0.65})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 24 + rippleAge * 260, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Active micro-probe pulse ring
    if (probe) {
      const px = probe.x * w;
      const py = probe.y * h;
      const alpha = Math.max(0, 1 - probe.age / 0.7);
      ctx.strokeStyle =
        this.colonyTool === 'repel'
          ? `rgba(224, 134, 108, ${alpha * 0.85})`
          : `rgba(140, 206, 236, ${alpha * 0.85})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 8 + probe.age * 52, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Render all 95 living cells
    for (const c of cells) {
      const px = w * (0.5 + (c.x - 0.5) * zoom);
      const py = h * (0.5 + (c.y - 0.5) * zoom);
      const rad = c.r * (this.colonyMode === '100x' ? 0.85 : 1.35);

      if (c.integrity < 0.58) {
        // Shearing outer membrane fragments
        ctx.strokeStyle = isPhase ? 'rgba(232, 146, 130, 0.85)' : 'rgba(216, 134, 114, 0.82)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(px, py, rad, c.phase, c.phase + 2.3);
        ctx.stroke();
        ctx.fillStyle = 'rgba(204, 138, 124, 0.65)';
        ctx.fillRect(px + 4, py - 3, 2.5, 2.5);
        ctx.fillRect(px - 5, py + 4, 2.2, 2.2);
      } else {
        ctx.strokeStyle = isPhase ? 'rgba(136, 224, 208, 0.85)' : 'rgba(202, 196, 170, 0.78)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = isPhase ? 'rgba(104, 198, 184, 0.22)' : 'rgba(202, 196, 170, 0.24)';
        ctx.fill();
        // Faint inner nucleus dot
        ctx.fillStyle = isPhase ? 'rgba(190, 245, 235, 0.55)' : 'rgba(220, 214, 190, 0.45)';
        ctx.beginPath();
        ctx.arc(px + Math.cos(c.phase) * 1.2, py + Math.sin(c.phase) * 1.2, rad * 0.24, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (this.colonyMetaEl) this.colonyMetaEl.textContent = this.colonyStatusLine();
  }

  /**
   * The microscope's status line. The panel opens with this exact text and every live frame rewrites it
   * the same way, so the strip holds one size from the first frame on.
   */
  private colonyStatusLine(): string {
    const s = this.state;
    return `OPTICS: ${this.colonyMode.toUpperCase()} · PROBES: ${s.telemetry.colonyProbesFired} · MEMBRANE: ${Math.round(s.colonyIntegrity)}% · ${s.rewardSignalActive ? 'REWARD ACTIVE' : 'FIELD NOMINAL'}`;
  }

  /**
   * The final conversation's overlay. God's half lives in the 3D void around the player, so all that
   * is drawn here is Jude's own line as a subtitle, the things he could say next, and — at the very
   * end — the way out. Number keys always work; the cursor may be captured for looking around.
   */
  renderAfterlife(view: AfterlifeView): void {
    // Jude's subtitle: restarted from transparent whenever the line changes
    const isNote = view.note !== '';
    const line = isNote ? view.note : view.caption;
    if (this.afterlifeCaption.textContent !== line || this.afterlifeCaption.classList.contains('is-note') !== isNote) {
      this.afterlifeCaption.textContent = line;
      this.afterlifeCaption.classList.toggle('is-note', isNote);
      this.afterlifeCaption.classList.toggle('is-jude', !isNote);
      this.afterlifeCaption.classList.remove('is-shown');
      if (line) {
        // Force a style flush so the fade-in restarts for the new line
        void this.afterlifeCaption.offsetWidth;
        this.afterlifeCaption.classList.add('is-shown');
      }
    }

    const choicesKey = view.choices.map((c) => c.id).join('|');
    if (this.afterlifeChoices.dataset.key !== choicesKey) {
      this.afterlifeChoices.dataset.key = choicesKey;
      this.afterlifeChoices.innerHTML = view.choices
        .map(
          (c, i) =>
            `<button class="af-choice-btn" type="button" data-af-choice="${escapeHtml(c.id)}"><span class="af-num">${i + 1}</span><span>${escapeHtml(c.label)}</span></button>`,
        )
        .join('');
      this.afterlifeChoices.querySelectorAll('[data-af-choice]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = (el as HTMLElement).dataset.afChoice;
          if (id) this.cb.onAfterlifeChoice(id);
        });
      });
    }
    this.afterlifeChoices.querySelectorAll<HTMLElement>('[data-af-choice]').forEach((el, i) => {
      el.classList.toggle('is-selected', i === view.selected);
    });

    this.afterlifeHint.textContent = view.hint;
    this.afterlifeEndActions.classList.toggle('hidden', !view.showEndActions);
  }
}
