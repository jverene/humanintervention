import { GamePhase } from '../types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private hvacGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private humGain: GainNode | null = null;
  private humOsc: OscillatorNode | null = null;
  private humOsc2: OscillatorNode | null = null;
  private centrifugeGain: GainNode | null = null;
  private centrifugeOsc: OscillatorNode | null = null;
  private radioGain: GainNode | null = null;
  private noiseNodes: AudioBufferSourceNode[] = [];
  private afterlifeGain: GainNode | null = null;
  private afterlifeNodes: AudioNode[] = [];

  private volume = 0.75;
  private muted = false;
  private started = false;
  private silenced = false;

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0;
      this.ambientGain.connect(this.masterGain);

      this.setupAmbience();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.started = true;
  }

  private createNoiseBuffer(seconds = 4, brown = false): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.025 * white) / 1.025;
        data[i] = last * 3.1;
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }

  private setupAmbience(): void {
    if (!this.ctx || !this.ambientGain) return;

    // 1. Ventilation / HVAC low filtered brown noise
    const hvacSrc = this.ctx.createBufferSource();
    hvacSrc.buffer = this.createNoiseBuffer(5, true);
    hvacSrc.loop = true;
    const hvacFilter = this.ctx.createBiquadFilter();
    hvacFilter.type = 'lowpass';
    hvacFilter.frequency.value = 185;
    this.hvacGain = this.ctx.createGain();
    this.hvacGain.gain.value = 0.14;
    hvacSrc.connect(hvacFilter);
    hvacFilter.connect(this.hvacGain);
    this.hvacGain.connect(this.ambientGain);
    hvacSrc.start();
    this.noiseNodes.push(hvacSrc);

    // 2. Rain against dark lab glass (bandpassed soft pink-ish hiss)
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.createNoiseBuffer(4, false);
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1450;
    rainFilter.Q.value = 0.9;
    const rainLP = this.ctx.createBiquadFilter();
    rainLP.type = 'lowpass';
    rainLP.frequency.value = 2600;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.028;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainLP);
    rainLP.connect(this.rainGain);
    this.rainGain.connect(this.ambientGain);
    rainSrc.start();
    this.noiseNodes.push(rainSrc);

    // 3. 60Hz & 120Hz electrical bench / power supply hum
    this.humGain = this.ctx.createGain();
    this.humGain.gain.value = 0.022;
    this.humGain.connect(this.ambientGain);

    this.humOsc = this.ctx.createOscillator();
    this.humOsc.type = 'sine';
    this.humOsc.frequency.value = 60;
    this.humOsc.connect(this.humGain);
    this.humOsc.start();

    this.humOsc2 = this.ctx.createOscillator();
    this.humOsc2.type = 'triangle';
    this.humOsc2.frequency.value = 120;
    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.25;
    this.humOsc2.connect(subGain);
    subGain.connect(this.humGain);
    this.humOsc2.start();

    // 4. Mini bench centrifuge rotor hum (toggled by player)
    this.centrifugeGain = this.ctx.createGain();
    this.centrifugeGain.gain.value = 0;
    this.centrifugeGain.connect(this.ambientGain);
    this.centrifugeOsc = this.ctx.createOscillator();
    this.centrifugeOsc.type = 'triangle';
    this.centrifugeOsc.frequency.value = 168;
    const cfFilter = this.ctx.createBiquadFilter();
    cfFilter.type = 'lowpass';
    cfFilter.frequency.value = 420;
    this.centrifugeOsc.connect(cfFilter);
    cfFilter.connect(this.centrifugeGain);
    this.centrifugeOsc.start();

    // 5. Quiet late-night Seattle weather radio static bed (toggled by player)
    const radioSrc = this.ctx.createBufferSource();
    radioSrc.buffer = this.createNoiseBuffer(4, false);
    radioSrc.loop = true;
    const radioBP = this.ctx.createBiquadFilter();
    radioBP.type = 'bandpass';
    radioBP.frequency.value = 1150;
    radioBP.Q.value = 2.6;
    this.radioGain = this.ctx.createGain();
    this.radioGain.gain.value = 0;
    radioSrc.connect(radioBP);
    radioBP.connect(this.radioGain);
    this.radioGain.connect(this.ambientGain);
    radioSrc.start();
    this.noiseNodes.push(radioSrc);
  }

  setSettings(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  updateForPhase(phase: GamePhase, paused: boolean, lookingAtPower: boolean): void {
    if (!this.ctx || !this.ambientGain || !this.started) return;
    const now = this.ctx.currentTime;

    if (phase === 'afterlife' || phase === 'death_unplug' || phase === 'death_breakout') {
      this.silenced = true;
      this.ambientGain.gain.setTargetAtTime(0, now, 0.02);
      return;
    }

    this.silenced = false;
    if (phase === 'title') {
      this.ambientGain.gain.setTargetAtTime(0.32, now, 0.4);
      return;
    }

    const pauseScale = paused ? 0.3 : 1.0;

    // Audio becomes increasingly sparse near the ending
    let hvac = 0.14;
    let rain = 0.028;
    let hum = lookingAtPower ? 0.046 : 0.022;

    if (phase === 'prediction') {
      hvac = 0.12;
      rain = 0.024;
      hum = lookingAtPower ? 0.05 : 0.024;
    } else if (phase === 'autonomous_trial') {
      hvac = 0.095;
      rain = 0.017;
      hum = lookingAtPower ? 0.055 : 0.028;
    } else if (phase === 'crisis') {
      hvac = 0.055;
      rain = 0.008;
      hum = lookingAtPower ? 0.062 : 0.032;
    }

    this.ambientGain.gain.setTargetAtTime(pauseScale, now, 0.25);
    this.hvacGain?.gain.setTargetAtTime(hvac, now, 0.4);
    this.rainGain?.gain.setTargetAtTime(rain, now, 0.4);
    this.humGain?.gain.setTargetAtTime(hum, now, 0.25);
  }

  playKeyClick(isEnter = false): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isEnter ? 190 : 320 + Math.random() * 60, now);
    osc.frequency.exponentialRampToValueAtTime(isEnter ? 68 : 110, now + (isEnter ? 0.048 : 0.025));

    gain.gain.setValueAtTime(isEnter ? 0.16 : 0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + (isEnter ? 0.055 : 0.03));

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playUiTick(soft = true): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(soft ? 740 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(soft ? 520 : 640, now + 0.035);
    gain.gain.setValueAtTime(soft ? 0.04 : 0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.045);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playChime(kind: 'prediction' | 'alert' | 'nominal'): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const freqs =
      kind === 'prediction'
        ? [528, 660]
        : kind === 'alert'
          ? [440, 392]
          : [587, 784];

    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.11;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(kind === 'alert' ? 0.065 : 0.045, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  /** The armed final pulse: a hum that climbs in pitch until the capacitor is full (3.2 s). */
  playFinalCharge(): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const dur = 3.2;
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    overtone.type = 'sine';
    osc.frequency.setValueAtTime(70, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + dur);
    overtone.frequency.setValueAtTime(140, now);
    overtone.frequency.exponentialRampToValueAtTime(1120, now + dur);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(500, now);
    lp.frequency.exponentialRampToValueAtTime(2400, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + dur);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.25);
    osc.connect(lp);
    overtone.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    overtone.start(now);
    osc.stop(now + dur + 0.3);
    overtone.stop(now + dur + 0.3);
  }

  playPulseDischarge(intensityMv: number, durationMs: number): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const dur = Math.min(0.65, Math.max(0.14, durationMs / 1000));
    const norm = Math.min(1, Math.max(0, (intensityMv - 40) / 100));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115 + norm * 95, now);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340 + norm * 380;
    filter.Q.value = 3.2;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055 + norm * 0.04, now + 0.02);
    gain.gain.setValueAtTime(0.045 + norm * 0.03, now + dur * 0.75);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  playPhoneVibrate(): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    [0, 0.24].forEach((offset) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(92, now + offset);
      const lp = this.ctx!.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.07, now + offset + 0.02);
      gain.gain.linearRampToValueAtTime(0.055, now + offset + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + offset + 0.17);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.19);
    });
  }

  playCoffeeSip(): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    // Ceramic set-down tap
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(175, now + 0.42);
    gain.gain.setValueAtTime(0.001, now + 0.35);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.356);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.44);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now + 0.35);
    osc.stop(now + 0.46);
  }

  /**
   * Unplug death: a small, mundane sound no louder than a stapler closing.
   * No dramatic boom, no horror sting.
   */
  playUnplugStaplerSnap(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Immediate cut of ambient lab audio
    if (this.ambientGain) {
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setValueAtTime(0, now);
    }

    // Crisp tiny mechanical snap (stapler closing)
    const buffer = this.createNoiseBuffer(0.04, false);
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 1850;
    hp.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);

    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.038);

    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'square';
    clickOsc.frequency.setValueAtTime(520, now);
    clickOsc.frequency.exponentialRampToValueAtTime(140, now + 0.018);
    clickGain.gain.setValueAtTime(0.085, now);
    clickGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.022);
    clickOsc.connect(clickGain);
    clickGain.connect(this.masterGain);
    clickOsc.start(now);
    clickOsc.stop(now + 0.026);

    this.silenced = true;
  }

  /**
   * Colony breakout: glass fracture followed by brief sharp physical impact, then dead silence.
   */
  playBreakoutSequence(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Glass stress crack at t=0.12s
    const crackBuf = this.createNoiseBuffer(0.12, false);
    const crack = this.ctx.createBufferSource();
    crack.buffer = crackBuf;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'highpass';
    crackFilter.frequency.value = 2600;
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now + 0.12);
    crackGain.gain.linearRampToValueAtTime(0.24, now + 0.135);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(this.masterGain);
    crack.start(now + 0.12);
    crack.stop(now + 0.26);

    // Enclosure burst at t=0.45s
    const shatterBuf = this.createNoiseBuffer(0.22, false);
    const shatter = this.ctx.createBufferSource();
    shatter.buffer = shatterBuf;
    const shatterBP = this.ctx.createBiquadFilter();
    shatterBP.type = 'bandpass';
    shatterBP.frequency.value = 1900;
    shatterBP.Q.value = 0.8;
    const shatterGain = this.ctx.createGain();
    shatterGain.gain.setValueAtTime(0.001, now + 0.45);
    shatterGain.gain.linearRampToValueAtTime(0.32, now + 0.465);
    shatterGain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    shatter.connect(shatterBP);
    shatterBP.connect(shatterGain);
    shatterGain.connect(this.masterGain);
    shatter.start(now + 0.45);
    shatter.stop(now + 0.7);

    // Sharp physical impact at t=0.82s followed by instant silence
    const thudOsc = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(145, now + 0.82);
    thudOsc.frequency.exponentialRampToValueAtTime(36, now + 0.94);
    thudGain.gain.setValueAtTime(0.38, now + 0.82);
    thudGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.96);
    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(now + 0.82);
    thudOsc.stop(now + 0.97);

    // Hard cut to total silence at t=0.98s
    if (this.ambientGain) {
      this.ambientGain.gain.setValueAtTime(0, now + 0.96);
    }
    this.silenced = true;
  }

  enterSilence(): void {
    this.silenced = true;
    if (this.ctx && this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
    }
  }

  /** A low, breathing drone under the final conversation. The lab itself stays silent. */
  enterAfterlifeDrone(): void {
    if (!this.ctx || !this.masterGain) return;
    this.stopAfterlifeDrone();
    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.exponentialRampToValueAtTime(0.5, now + 3);
    bus.connect(this.masterGain);
    this.afterlifeGain = bus;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    lp.connect(bus);
    for (const [f, detune] of [
      [55, -6],
      [55, 7],
      [82.5, 3],
      [110, -4],
    ] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(lp);
      osc.start(now);
      this.afterlifeNodes.push(osc);
    }
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.value = 0.18;
    lfo.connect(lfoDepth);
    lfoDepth.connect(bus.gain);
    lfo.start(now);
    this.afterlifeNodes.push(lfo, lfoDepth);
  }

  /** God answers: a chord that swells up out of the drone and sinks back into it. */
  playGodVoice(): void {
    if (!this.ctx || !this.afterlifeGain) return;
    const now = this.ctx.currentTime;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, now);
    lp.frequency.exponentialRampToValueAtTime(1500, now + 1.2);
    lp.frequency.exponentialRampToValueAtTime(260, now + 3.6);
    const swell = this.ctx.createGain();
    swell.gain.setValueAtTime(0.0001, now);
    swell.gain.exponentialRampToValueAtTime(0.22, now + 0.9);
    swell.gain.exponentialRampToValueAtTime(0.0001, now + 4.2);
    lp.connect(swell);
    swell.connect(this.afterlifeGain);
    for (const f of [110, 165, 220, 275, 330]) {
      for (const detune of [-7, 6]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        osc.detune.value = detune;
        osc.connect(lp);
        osc.start(now);
        osc.stop(now + 4.4);
      }
    }
  }

  /** God says nothing: the drone drops away under the question. */
  playGodSilence(): void {
    if (!this.ctx || !this.afterlifeGain) return;
    this.afterlifeGain.gain.setTargetAtTime(0.14, this.ctx.currentTime, 1.6);
  }

  private stopAfterlifeDrone(): void {
    if (this.ctx && this.afterlifeGain) {
      const now = this.ctx.currentTime;
      this.afterlifeGain.gain.cancelScheduledValues(now);
      this.afterlifeGain.gain.setTargetAtTime(0.0001, now, 0.15);
      const nodes = this.afterlifeNodes;
      window.setTimeout(() => {
        for (const n of nodes) {
          if ('stop' in n) (n as OscillatorNode).stop();
          n.disconnect();
        }
      }, 900);
    }
    this.afterlifeGain = null;
    this.afterlifeNodes = [];
  }

  setCentrifugeSpinning(on: boolean): void {
    if (!this.ctx || !this.centrifugeGain || !this.centrifugeOsc || this.silenced) return;
    const now = this.ctx.currentTime;
    this.centrifugeGain.gain.setTargetAtTime(on ? 0.045 : 0, now, 0.35);
    this.centrifugeOsc.frequency.setTargetAtTime(on ? 235 : 130, now, 0.45);
  }

  setRadioOn(on: boolean): void {
    if (!this.ctx || !this.radioGain || this.silenced) return;
    const now = this.ctx.currentTime;
    this.radioGain.gain.setTargetAtTime(on ? 0.024 : 0, now, 0.2);
  }

  playLampSwitch(): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.02);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.026);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  playGlassTap(): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1420, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.06);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.075);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playMicroProbe(): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.055);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.065);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playFluorescentFlicker(): void {
    if (!this.ctx || !this.masterGain || this.silenced) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120, now);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 380;
    bp.Q.value = 4;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.022, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);
    osc.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  resetForRestart(): void {
    this.stopAfterlifeDrone();
    this.silenced = false;
    if (this.ctx && this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.2);
    }
    this.setCentrifugeSpinning(false);
    this.setRadioOn(false);
  }
}
