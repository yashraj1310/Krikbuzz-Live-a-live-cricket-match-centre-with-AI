import { describe, expect, it } from 'vitest';
import {
  calculateRunRate,
  computeNextBallState,
  computeNextPredictableTarget,
  createMatchFormatSchema,
  deliveryInputSchema,
  formatOversDisplay,
  getRunsBucket,
  normalizeDelivery,
  resolveOversForFormat,
  scorePrediction,
  type InningsProgressInput,
} from '@krikbuzz/shared';

function makeInnings(overrides: Partial<InningsProgressInput> = {}): InningsProgressInput {
  return {
    oversPerInnings: 5,
    wicketsLimit: 10,
    inningsNumber: 1,
    targetRuns: null,
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    deliveriesInCurrentOver: 0,
    ...overrides,
  };
}

describe('Cricket Scoring Engine Pure Unit Suite', () => {
  it('resolves multi-format overs (T5, T10, T20, ODI, CUSTOM) and validates schema bounds', () => {
    expect(resolveOversForFormat('T5')).toBe(5);
    expect(resolveOversForFormat('T10')).toBe(10);
    expect(resolveOversForFormat('T20')).toBe(20);
    expect(resolveOversForFormat('ODI')).toBe(50);
    expect(resolveOversForFormat('CUSTOM', 16)).toBe(16);

    expect(
      createMatchFormatSchema.safeParse({
        id: 'ind-aus-odi',
        title: 'India vs Australia ODI',
        format: 'ODI',
        teamAId: 'ind',
        teamBId: 'aus',
      }).success,
    ).toBe(true);

    expect(
      createMatchFormatSchema.safeParse({
        id: 'same-team',
        title: 'Invalid Same Team Fixture',
        format: 'T20',
        teamAId: 'ind',
        teamBId: 'ind',
      }).success,
    ).toBe(false);
  });

  it('distinguishes legal balls vs extras accurately and rejects invalid cricket combinations', () => {
    expect(formatOversDisplay(0)).toBe('0.0');
    expect(formatOversDisplay(5)).toBe('0.5');
    expect(formatOversDisplay(6)).toBe('1.0');
    expect(formatOversDisplay(119)).toBe('19.5');
    expect(formatOversDisplay(300)).toBe('50.0');
    expect(calculateRunRate(60, 30)).toBe(12);
    expect(calculateRunRate(10, 0)).toBe(0);

    const wide = normalizeDelivery({ extraType: 'wide', runs: 1 });
    expect(wide.isLegal).toBe(false);
    expect(wide.runsTotal).toBe(2);
    expect(wide.runsExtras).toBe(2);
    expect(wide.runsBatter).toBe(0);

    const noBallFour = normalizeDelivery({ extraType: 'no_ball', runs: 4 });
    expect(noBallFour.isLegal).toBe(false);
    expect(noBallFour.runsTotal).toBe(5);
    expect(noBallFour.runsBatter).toBe(4);
    expect(noBallFour.runsExtras).toBe(1);

    const legBye = normalizeDelivery({ extraType: 'leg_bye', runs: 2 });
    expect(legBye.isLegal).toBe(true);
    expect(legBye.runsTotal).toBe(2);
    expect(legBye.runsBatter).toBe(0);
    expect(legBye.runsExtras).toBe(2);

    // Invalid cricket combinations blocked by Zod schema
    expect(deliveryInputSchema.safeParse({ extraType: 'wide', runs: 6 }).success).toBe(false);
    expect(
      deliveryInputSchema.safeParse({ extraType: 'wide', isWicket: true, wicketType: 'bowled' })
        .success,
    ).toBe(false);
    expect(
      deliveryInputSchema.safeParse({ extraType: 'no_ball', isWicket: true, wicketType: 'caught' })
        .success,
    ).toBe(false);
    expect(
      deliveryInputSchema.safeParse({
        extraType: 'none',
        isWicket: true,
        runs: 1,
        wicketType: 'lbw',
      }).success,
    ).toBe(false);
  });

  it('attributes over completion pre-increment and rotates strike correctly', () => {
    // Ball 6 of over 1 with 1 run: both odd-run swap and over-end swap cancel out -> same striker stays
    const over1Ball6Single = computeNextBallState(makeInnings({ legalBalls: 5, totalRuns: 8 }), {
      runs: 1,
    });
    expect(over1Ball6Single.overNumber).toBe(1);
    expect(over1Ball6Single.oversDisplay).toBe('1.0');
    expect(over1Ball6Single.overCompleted).toBe(true);
    expect(over1Ball6Single.shouldSwapStrike).toBe(false);
    expect(over1Ball6Single.shouldRotateBowler).toBe(true);

    // Ball 6 of over 1 with 0 runs: over-end swap flips strike
    const over1Ball6Dot = computeNextBallState(makeInnings({ legalBalls: 5, totalRuns: 8 }), {
      runs: 0,
    });
    expect(over1Ball6Dot.overCompleted).toBe(true);
    expect(over1Ball6Dot.shouldSwapStrike).toBe(true);

    // Opening wide stays at 0.0 overs in over 1
    const openingWide = computeNextBallState(makeInnings({ legalBalls: 0 }), {
      extraType: 'wide',
      runs: 0,
    });
    expect(openingWide.overNumber).toBe(1);
    expect(openingWide.oversDisplay).toBe('0.0');
    expect(openingWide.nextLegalBalls).toBe(0);
    expect(openingWide.overCompleted).toBe(false);
  });

  it('ends innings immediately on 2nd-innings target chase, 10th wicket, or format over limit', () => {
    const chaseWon = computeNextBallState(
      makeInnings({
        oversPerInnings: 20,
        inningsNumber: 2,
        targetRuns: 150,
        totalRuns: 146,
        legalBalls: 80,
      }),
      { runs: 4 },
    );
    expect(chaseWon.targetReached).toBe(true);
    expect(chaseWon.inningsEnded).toBe(true);
    expect(chaseWon.matchEnded).toBe(true);

    const allOut = computeNextBallState(makeInnings({ wickets: 9, legalBalls: 10 }), {
      isWicket: true,
      wicketType: 'bowled',
    });
    expect(allOut.nextWickets).toBe(10);
    expect(allOut.inningsEnded).toBe(true);

    const odiFinalBall = computeNextBallState(
      makeInnings({ oversPerInnings: 50, legalBalls: 299 }),
      { runs: 2 },
    );
    expect(odiFinalBall.oversDisplay).toBe('50.0');
    expect(odiFinalBall.overNumber).toBe(50);
    expect(odiFinalBall.inningsEnded).toBe(true);
  });

  it('computes prediction targets and 10/3/0 bucket scoring cleanly', () => {
    expect(getRunsBucket(0)).toBe('0-5');
    expect(getRunsBucket(5)).toBe('0-5');
    expect(getRunsBucket(6)).toBe('6-10');
    expect(getRunsBucket(10)).toBe('6-10');
    expect(getRunsBucket(11)).toBe('11+');
    expect(getRunsBucket(36)).toBe('11+');

    expect(scorePrediction('0-5', '0-5')).toEqual({ points: 10, outcome: 'exact' });
    expect(scorePrediction('0-5', '6-10')).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePrediction('0-5', '11+')).toEqual({ points: 0, outcome: 'miss' });
    expect(scorePrediction('6-10', '11+')).toEqual({ points: 3, outcome: 'adjacent' });

    // Before ball 1 of innings 1 over 1: over 1 itself is still open
    expect(
      computeNextPredictableTarget({
        matchStatus: 'live',
        oversPerInnings: 5,
        currentInnings: 1,
        currentInningsLegalBalls: 0,
        currentOverStarted: false,
      }),
    ).toEqual({ innings: 1, over: 1 });

    // Once over 5 of innings 1 starts, next predictable target advances cleanly to innings 2 over 1
    expect(
      computeNextPredictableTarget({
        matchStatus: 'live',
        oversPerInnings: 5,
        currentInnings: 1,
        currentInningsLegalBalls: 25,
        currentOverStarted: true,
      }),
    ).toEqual({ innings: 2, over: 1 });

    // Completed match returns null
    expect(
      computeNextPredictableTarget({
        matchStatus: 'completed',
        oversPerInnings: 5,
        currentInnings: 2,
        currentInningsLegalBalls: 30,
        currentOverStarted: false,
      }),
    ).toBeNull();
  });
});
