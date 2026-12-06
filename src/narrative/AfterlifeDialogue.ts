import type { PlayerTelemetry } from '../types.ts';

export type AfterlifeSpeaker = 'jude' | 'god' | 'stage';

export interface AfterlifeLine {
  speaker: AfterlifeSpeaker;
  text: string;
}

/** Miniature vision God sets before Jude, making the analogy literal. */
export type VisionId =
  | 'dishes' // cells choosing in a dish
  | 'script' // Jude's sequence, already written
  | 'key' // a giant finger over a key
  | 'clock' // a trial running out
  | 'plug' // a hand at the plug
  | 'waiting' // a cell pressing at the wall of its field
  | 'field' // the damaging band, with the reward beyond it
  | 'stamp' // FAILURE stamped on a note
  | 'window' // a warning being closed
  | 'eye'; // a giant eye over a little lab

export interface AfterlifeChoice {
  id: string;
  label: string;
  judeLine: string;
  /** null: God says nothing. */
  godReply: string | null;
  /** Vision shown while God answers. */
  vision: VisionId | null;
  nextStep: number | 'final_silence';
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

  getChoices(): AfterlifeChoice[] {
    if (this.ended) return [];
    const t = this.telemetry;
    const f = this.facts();

    // STEP 0 — Opening. The route decides the first line.
    if (this.step === 0) {
      if (f.byPulse) {
        return [{
          id: 'open_breakout', label: '“You knew I wouldn’t pull it.”', judeLine: 'You knew I wouldn’t pull it.',
          godReply: 'Yes. Your sequence was written before you sat down. You pressed the key the way they walked into the field — certain you were choosing.',
          vision: 'script', nextStep: 1,
        }];
      }
      if (f.byDelay) {
        return [{
          id: 'open_breakout', label: '“You knew I wouldn’t pull it.”', judeLine: 'You knew I wouldn’t pull it.',
          godReply: 'Yes. Your sequence was written before you sat down. You waited and told yourself you were choosing. So did they, right up to the glass.',
          vision: 'waiting', nextStep: 1,
        }];
      }
      return [{
        id: 'open_unplug', label: '“You knew I would pull it.”', judeLine: 'You knew I would pull it.',
        godReply: 'Yes. Your sequence was written before you sat down. You reached for the plug exactly where I wrote it.',
        vision: 'plug', nextStep: 1,
      }];
    }

    // STEP 1 — Agency
    if (this.step === 1) {
      const choices: AfterlifeChoice[] = [
        {
          id: 'what_choice', label: '“Then what choice did I have?”', judeLine: 'Then what choice did I have?',
          godReply: 'You made it. Every cell in that dish was choosing too — toward the reward, away from the charge. Did you count those as choices?',
          vision: 'dishes', nextStep: 2,
        },
      ];
      let extra: AfterlifeChoice | null = null;
      if (f.byPulse) {
        extra = {
          id: 'almost_done', label: '“It was at ninety-eight percent. One more key.”', judeLine: 'It was at ninety-eight percent. One more key.',
          godReply: 'You pressed it. They were at ninety-eight percent too — one field from the reward. You did not wait to see whether they would have chosen it.',
          vision: 'key', nextStep: 2,
        };
      } else if (f.byDelay) {
        extra = {
          id: 'looked_for_way', label: '“I was looking for another way to stop it.”', judeLine: 'I was looking for another way to stop it.',
          godReply: 'You waited until there was none. So did they. Every one of them ran the field until it killed them.',
          vision: 'waiting', nextStep: 2,
        };
      } else if (f.early && f.timing === 'early_calibration') {
        extra = {
          id: 'stopped_before', label: '“I stopped before the trial even began.”', judeLine: 'I stopped before the trial even began.',
          godReply: 'You decided when to stop. That was you ending a trial on your own judgement. I am making the same decision about yours right now.',
          vision: 'clock', nextStep: 2,
        };
      } else if (f.early && f.timing === 'early_prediction') {
        extra = {
          id: 'typed_before', label: '“The machine typed before I did.”', judeLine: 'The machine typed before I did.',
          godReply: 'You moved anyway. The model that typed your pulse knew you would — the way your model knew what the colony would do.',
          vision: 'script', nextStep: 2,
        };
      } else if (f.early && f.timing === 'mid_trial') {
        extra = {
          id: 'clean_numbers', label: '“The numbers were still clean. I pulled it anyway.”', judeLine: 'The numbers were still clean. I pulled it anyway.',
          godReply: 'You chose the moment. This is what a choice looks like from the inside: a cell turning toward the light, sure that it decided.',
          vision: 'clock', nextStep: 2,
        };
      }
      if (extra) choices.push(extra);
      return choices;
    }

    // STEP 2 — Determinism
    if (this.step === 2) {
      return [
        {
          id: 'made_me_this_way',
          label: '“No. You made me this way. My brain, my parents, the company. You knew what I would do before I did it.”',
          judeLine: 'No. You made me this way. My brain, my parents, the company. You knew what I would do before I did it.',
          godReply: 'Yes. You made C-44 what it was — grew it, fed it, set its reward — and knew what it would do before it did it. You never let that stop you from grading it.',
          vision: 'eye',
          nextStep: 3,
        },
      ];
    }

    // STEP 3 — "Then none of it was my fault." God answers with the player's own standard.
    if (this.step === 3) {
      let reply: string;
      let vision: VisionId;
      if (f.calledFailure && !f.corrected) {
        reply = 'Then say it the way you said it of them: ‘The colony failed.’ Those cells were made the way they were, and you still wrote ‘failure’ in your notes.';
        vision = 'stamp';
      } else if (f.calledFailure && f.corrected) {
        reply = 'You wrote ‘failure’ first and corrected it after. They were made the way they were, and you still reached for the word.';
        vision = 'stamp';
      } else if (t.readDanielPost) {
        reply = 'You did not offer Daniel that defence. You read what the company made of him, and went back to the trial.';
        vision = 'window';
      } else if (t.lenaReply === 'secular') {
        reply = 'You told Lena they were only chemical reactions. So are yours.';
        vision = 'dishes';
      } else if (t.lenaReply === 'playful') {
        reply = 'You joked about being their god. I am not joking.';
        vision = 'eye';
      } else if (t.minimizedOperatorDesignedWarning) {
        reply = 'You closed the warning that named you as part of the design. I did not design you any differently.';
        vision = 'window';
      } else {
        reply = 'You set the reward on the far side of a field that kills them, and called what crawled toward it a choice. Thirty thousand dollars is my reward signal.';
        vision = 'field';
      }
      return [{ id: 'none_my_fault', label: '“Then none of it was my fault.”', judeLine: 'Then none of it was my fault.', godReply: reply, vision, nextStep: 4 }];
    }

    // STEP 4 — Self-justification, answered only with what the player actually did.
    if (this.step === 4) {
      const choices: AfterlifeChoice[] = [];
      if (f.early) {
        // Jude pulled before the colony was ever harmed: the conversation reflects what he understood at this point.
        if (f.timing === 'early_calibration') {
          choices.push({
            id: 'stopped_before_it_started', label: '“I stopped before it started.”', judeLine: 'I stopped before it started.',
            godReply: 'You did. That was you ending a trial on your own judgement. I am making the same decision about yours right now.',
            vision: 'clock', nextStep: 5,
          });
        } else if (f.timing === 'early_prediction') {
          choices.push({
            id: 'prove_model_wrong', label: '“I pulled it to prove the model wrong.”', judeLine: 'I pulled it to prove the model wrong.',
            godReply: 'You did. The model will be corrected for the next operator. It will predict them too.',
            vision: 'script', nextStep: 5,
          });
        } else {
          choices.push({
            id: 'stopped_before_hurt', label: '“I stopped before they were hurt.”', judeLine: 'I stopped before they were hurt.',
            godReply: 'Yes. I have stopped trials early too.',
            vision: 'clock', nextStep: 5,
          });
        }
        choices.push({
          id: 'cells_early', label: '“They were cells.”', judeLine: 'They were cells.',
          godReply: 'They were. So are you. They never reached their field. You are standing in yours.',
          vision: 'dishes', nextStep: 5,
        });
        return choices;
      }

      if (f.calledFailure && !f.corrected) {
        // Canonical exchange.
        choices.push({
          id: 'they_were_cells', label: '“They were cells.”', judeLine: 'They were cells.',
          godReply: 'They were cells. And who’s to say you aren’t just a cell in my creation?',
          vision: 'dishes', nextStep: 5,
        });
      } else if (f.calledFailure && f.corrected) {
        choices.push({
          id: 'corrected_note',
          label: '“I corrected the note.”',
          judeLine: 'I corrected the note.',
          godReply: f.byPulse
            ? 'You changed the words, then pressed the key. The colony could not read the correction.'
            : f.byDelay
              ? 'You changed the words, and waited. The colony could not read the correction.'
              : 'You called them failures while the score was still climbing. The correction came after they did.',
          vision: 'stamp',
          nextStep: 5,
        });
        choices.push({
          id: 'cells_after_correction', label: '“They were cells.”', judeLine: 'They were cells.',
          godReply: 'They were cells. You called them failures first — and who’s to say you aren’t a cell in mine?',
          vision: 'dishes', nextStep: 5,
        });
      } else if (f.protocolFirst) {
        choices.push({
          id: 'wrote_protocol',
          label: '“I wrote that the protocol was harming them.”',
          judeLine: 'I wrote that the protocol was harming them.',
          godReply: f.byPulse
            ? 'And then you sent the next pulse. You wrote down that the trial was harming them, and kept your hand on the key.'
            : f.byDelay
              ? 'And then you stayed in the chair. You wrote down that the trial was harming them, and let it finish.'
              : f.afterProtocolNote > 0
                ? `And then you sent ${f.afterProtocolNote} more. You wrote down that the trial was harming them, and kept your hand on the key.`
                : 'Yes. And you stayed to the end of the trial anyway.',
          vision: f.byDelay || (f.afterProtocolNote === 0 && !f.byPulse) ? 'waiting' : 'key',
          nextStep: 5,
        });
        if (f.knewCost) {
          choices.push({
            id: 'handle_cost', label: '“Pulling it would have killed me.”', judeLine: 'Pulling it would have killed me.',
            godReply: 'Yes. Away from the charge, toward the reward. You did what you built them to do — and you graded them for it.',
            vision: 'field', nextStep: 5,
          });
        }
      } else {
        choices.push({
          id: 'they_were_cells',
          label: '“They were cells.”',
          judeLine: 'They were cells.',
          godReply: t.minimizedOperatorDesignedWarning
            ? 'They were cells. You closed the warning that named you as part of the design. And who’s to say you aren’t just a cell in mine?'
            : 'They were cells. You built the field they died in. And who’s to say you aren’t just a cell in my creation?',
          vision: t.minimizedOperatorDesignedWarning ? 'window' : 'field',
          nextStep: 5,
        });
        if (f.knewCost) {
          choices.push({
            id: 'handle_cost', label: '“Pulling it would have killed me.”', judeLine: 'Pulling it would have killed me.',
            godReply: 'Yes. Away from the charge, toward the reward. You did what you built them to do — and you graded them for it.',
            vision: 'field', nextStep: 5,
          });
        } else if (t.reportedAnomaly) {
          choices.push({
            id: 'reported_it',
            label: '“I reported it.”',
            judeLine: 'I reported it.',
            godReply: f.byDelay ? 'You reported it, and waited.' : f.byPulse ? 'You reported it, then pressed the key.' : 'You reported it, and watched.',
            vision: f.byDelay ? 'waiting' : f.byPulse ? 'key' : 'window',
            nextStep: 5,
          });
        }
      }

      if (t.requestedPause) {
        choices.push({
          id: 'asked_pause',
          label: '“I asked to pause the trial.”',
          judeLine: 'I asked to pause the trial.',
          godReply: f.late ? 'When they mentioned May, you kept going. You had someone to ask. They had you.' : 'You asked. You did not stop. They had no one to ask.',
          vision: 'clock',
          nextStep: 5,
        });
      }
      return choices;
    }

    // STEP 5 — The recognition. God says nothing; the dishes keep choosing.
    if (this.step === 5) {
      return [{ id: 'responding', label: '“They were responding to what I gave them.”', judeLine: 'They were responding to what I gave them.', godReply: null, vision: 'dishes', nextStep: 6 }];
    }

    // STEP 6 — Final line. No answer comes.
    if (this.step === 6) {
      return [{ id: 'so_was_i', label: '“So was I.”', judeLine: 'So was I.', godReply: null, vision: null, nextStep: FINAL_SILENCE }];
    }

    return [];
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
