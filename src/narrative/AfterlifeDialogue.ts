import type { PlayerTelemetry } from '../types.ts';

export type AfterlifeSpeaker = 'jude' | 'god' | 'stage';

export interface AfterlifeLine {
  speaker: AfterlifeSpeaker;
  text: string;
}

const FINAL_SILENCE = 'final_silence';

/**
 * The final conversation. Every line God speaks is gated on recorded player behaviour:
 * the dialogue never accuses Jude of something the player did not do.
 * God answers by making the analogy outright: Jude ran a trial on cells he made and graded;
 * he is a cell in a trial of God's.
 *
 * Steps: 0 opening · 1 what choice · 2 determinism · 3 fault · 4 self-justification · 5 "responding" · 6 "So was I."
 */
export class AfterlifeDialogue {
  private readonly telemetry: PlayerTelemetry;
  private step = 0;
  private ended = false;
  readonly transcript: AfterlifeLine[] = [];

  constructor(telemetry: PlayerTelemetry) {
    this.telemetry = telemetry;
  }

  isEnded(): boolean {
    return this.ended;
  }

  getStep(): number {
    return this.step;
  }

  private facts() {
    const t = this.telemetry;
    const breakout = t.deathRoute === 'breakout_pulse' || t.deathRoute === 'breakout_delay';
    const early = t.deathRoute === 'unplug_early';
    const earlyPulses = t.pulsesSentAfterReward - t.protocolNoteMark;
    return {
      breakout,
      early,
      late: t.deathRoute === 'unplug_late',
      byPulse: t.deathRoute === 'breakout_pulse',
      byDelay: t.deathRoute === 'breakout_delay',
      timing: t.unplugTiming,
      calledFailure: t.everCalledColonyFailure,
      corrected: t.correctedNoteToProtocol,
      /** Wrote the protocol note having never called the colony a failure. */
      protocolFirst: t.blamedProtocolEarly,
      /** Had read information stating the unit holds a lethal charge. */
      knewCost: t.readSafetyDoc || t.inspectedWarningLabel,
      afterReward: t.pulsesSentAfterReward,
      afterProtocolNote: earlyPulses > 0 ? earlyPulses : 0,
    };
  }

  selectChoice(choiceId: string): AfterlifeChoice | null {
    const choice = this.getChoices().find((c) => c.id === choiceId);
    if (!choice) return null;

    this.telemetry.afterlifeQuestionsAsked.push(choice.id);
    this.transcript.push({ speaker: 'jude', text: choice.judeLine });

    if (choice.godReply !== null) {
      this.transcript.push({ speaker: 'god', text: choice.godReply });
    } else if (choice.nextStep === FINAL_SILENCE) {
      // "No answer comes." is staged by the presenter after a held pause.
    } else {
      this.transcript.push({ speaker: 'stage', text: 'God says nothing.' });
    }

    if (choice.nextStep === FINAL_SILENCE) {
      this.ended = true;
    } else {
      this.step = choice.nextStep;
    }
    return choice;
  }
}
