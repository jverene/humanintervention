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
}
