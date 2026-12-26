import {
  AIProviderError,
  type AIProvider,
  type BallFactContext,
  type CommentaryLineItem,
  type VerifiedInningsSnapshot,
  type VerifiedMatchSnapshot,
} from './types.js';

export type MockFaultMode =
  | 'none'
  | 'rate_limit_429'
  | 'quota_exhausted'
  | 'outage'
  | 'malformed_json'
  | 'hallucination_attempt';

function buildGroundedBallLine(ball: BallFactContext): string {
  const prefix = `${ball.overs} ${ball.bowlerName} to ${ball.batterName}`;
  if (ball.isWicket) {
    return `${prefix}, OUT (${ball.wicketType ?? 'dismissed'})! Score moves to ${ball.scoreAfter}/${ball.wicketsAfter}.`;
  }
  if (ball.extraType === 'wide') {
    return `${prefix}, WIDE ball (${ball.runsTotal} extra${ball.runsTotal === 1 ? '' : 's'}). Total ${ball.scoreAfter}/${ball.wicketsAfter}.`;
  }
  if (ball.extraType === 'no_ball') {
    return `${prefix}, NO BALL! ${ball.runsTotal} run${ball.runsTotal === 1 ? '' : 's'} added, ${ball.scoreAfter}/${ball.wicketsAfter}.`;
  }
  if (ball.runsBatter === 6) {
    return `${prefix}, SIX! Launch into the stands, ${ball.scoreAfter}/${ball.wicketsAfter} (RR ${ball.runRateAfter}).`;
  }
  if (ball.runsBatter === 4) {
    return `${prefix}, FOUR! Crisp boundary through the gap, ${ball.scoreAfter}/${ball.wicketsAfter}.`;
  }
  if (ball.runsTotal === 0) {
    return `${prefix}, no run — tidy dot delivery, ${ball.scoreAfter}/${ball.wicketsAfter}.`;
  }
  return `${prefix}, ${ball.runsTotal} run${ball.runsTotal === 1 ? '' : 's'} taken, ${ball.scoreAfter}/${ball.wicketsAfter}.`;
}

export function answerFromVerifiedSnapshot(
  question: string,
  snapshot: VerifiedMatchSnapshot,
): { answer: string; refused: boolean } {
  const q = question.toLowerCase();

  const currentInn =
    snapshot.inningsSummaries.find((i) => i.inningsNumber === snapshot.currentInnings) ??
    snapshot.inningsSummaries[snapshot.inningsSummaries.length - 1];

  if (/\b(top\s*scorer|most\s*runs|highest\s*run|leading\s*run|best\s*batter)\b/.test(q)) {
    const top = snapshot.topScorers[0];
    if (!top || top.balls === 0) {
      return {
        answer: 'No batting runs or deliveries have been recorded yet in this match cycle.',
        refused: true,
      };
    }
    return {
      answer: `${top.name} (${top.teamShortName}) is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`,
      refused: false,
    };
  }

  if (/\b(top\s*bowler|most\s*wickets|leading\s*wicket|best\s*bowler)\b/.test(q)) {
    const topB = snapshot.topBowlers[0];
    if (!topB) {
      return {
        answer: 'No bowling figures are available yet in this match cycle.',
        refused: true,
      };
    }
    return {
      answer: `${topB.name} (${topB.teamShortName}) leads the bowling with ${topB.wickets} wicket${topB.wickets === 1 ? '' : 's'} for ${topB.runsConceded} runs in ${topB.overs} overs (economy ${topB.economy}).`,
      refused: false,
    };
  }

  if (/\b(wickets?|wickets?\s+(?:have\s+)?fallen|how\s+many\s+(?:wickets?|out))\b/.test(q)) {
    if (!currentInn) {
      return { answer: 'No innings data is currently recorded.', refused: true };
    }
    return {
      answer: `${currentInn.battingTeamShortName} have lost ${currentInn.wickets} wicket${currentInn.wickets === 1 ? '' : 's'} in innings ${currentInn.inningsNumber} (score ${currentInn.totalRuns}/${currentInn.wickets} in ${currentInn.overs} overs).`,
      refused: false,
    };
  }

  if (/\b(run\s*rate|crr|current\s*rate)\b/.test(q)) {
    if (!currentInn) {
      return { answer: 'No innings data is currently recorded.', refused: true };
    }
    return {
      answer: `The current run rate in innings ${currentInn.inningsNumber} is ${currentInn.runRate} (${currentInn.totalRuns}/${currentInn.wickets} in ${currentInn.overs} overs).`,
      refused: false,
    };
  }

  if (/\b(previous\s*over|last\s*over)\b/.test(q)) {
    const currOvers = snapshot.overRunsBreakdown.filter(
      (o) => o.inningsNumber === snapshot.currentInnings,
    );
    const prevOver = currOvers.length >= 2 ? currOvers[currOvers.length - 2] : currOvers[0];
    if (!prevOver) {
      return {
        answer: 'Not enough over deliveries have been recorded yet to report the previous over.',
        refused: true,
      };
    }
    return {
      answer: `In innings ${prevOver.inningsNumber} over ${prevOver.overNumber}, ${prevOver.runs} run${prevOver.runs === 1 ? '' : 's'} were scored.`,
      refused: false,
    };
  }

  if (/\b(last\s*ball|previous\s*ball|recent\s*ball|what\s*happened)\b/.test(q)) {
    if (!snapshot.lastBall) {
      return { answer: 'No deliveries have been bowled yet in this match.', refused: true };
    }
    return {
      answer: `Last ball (${snapshot.lastBall.overs}): ${buildGroundedBallLine(snapshot.lastBall)}`,
      refused: false,
    };
  }

  if (/\btoss\b/.test(q)) {
    return {
      answer: 'Toss information is not stored in this match record.',
      refused: true,
    };
  }

  if (/\b(score|scorecard|target|summary|status|who\s*won)\b/.test(q)) {
    if (!currentInn) {
      return { answer: 'No score data is available yet.', refused: true };
    }
    const targetNote = snapshot.targetRuns !== null ? ` Target is ${snapshot.targetRuns}.` : '';
    const resultNote = snapshot.resultText ? ` Result: ${snapshot.resultText}.` : '';
    return {
      answer: `${snapshot.title}: ${currentInn.battingTeamShortName} are ${currentInn.totalRuns}/${currentInn.wickets} in ${currentInn.overs} overs (RR ${currentInn.runRate}).${targetNote}${resultNote}`,
      refused: false,
    };
  }

  const matchedBatters = snapshot.topScorers.filter((b) => {
    const tokens = b.name
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((t) => t.length >= 4);
    return tokens.some((t) => q.includes(t));
  });
  const matchedBowlers = snapshot.topBowlers.filter((b) => {
    const tokens = b.name
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((t) => t.length >= 4);
    return tokens.some((t) => q.includes(t));
  });

  if (matchedBatters.length > 0 || matchedBowlers.length > 0) {
    const parts: string[] = [];
    for (const b of matchedBatters.slice(0, 3)) {
      parts.push(
        `${b.name} (${b.teamShortName}) batting: ${b.runs} runs off ${b.balls} balls (${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate})`,
      );
    }
    for (const bw of matchedBowlers.slice(0, 3)) {
      parts.push(
        `${bw.name} (${bw.teamShortName}) bowling: ${bw.wickets}/${bw.runsConceded} in ${bw.overs} overs (Econ ${bw.economy})`,
      );
    }
    return {
      answer: parts.join(' | '),
      refused: false,
    };
  }

  return {
    answer:
      'I can only answer questions backed by stored match statistics (score, wickets, run rate, top scorer, top bowler, over runs, and last ball). Stored match data does not contain enough information to answer that question.',
    refused: true,
  };
}

export class MockAIProvider implements AIProvider {
  readonly name = 'mock';
  readonly model = 'mock-deterministic-v1';
  private faultMode: MockFaultMode;

  constructor(faultMode: MockFaultMode = 'none') {
    this.faultMode = faultMode;
  }

  setFaultMode(mode: MockFaultMode): void {
    this.faultMode = mode;
  }

  private maybeThrowFault(): void {
    switch (this.faultMode) {
      case 'rate_limit_429':
        throw new AIProviderError('rate_limit', 'Mock 429 rate limit triggered');
      case 'quota_exhausted':
        throw new AIProviderError('quota_exhausted', 'Mock daily free quota exhausted');
      case 'outage':
        throw new AIProviderError('unavailable', 'Mock provider timeout/outage');
      case 'malformed_json':
        throw new AIProviderError('malformed', 'Mock malformed provider output');
      default:
        return;
    }
  }

  async generateCommentaryBatch(balls: readonly BallFactContext[]): Promise<CommentaryLineItem[]> {
    await Promise.resolve();
    this.maybeThrowFault();
    return balls.map((ball) => ({
      seq: ball.seq,
      line: buildGroundedBallLine(ball),
    }));
  }

  async answerMatchQuestion(
    question: string,
    snapshot: VerifiedMatchSnapshot,
  ): Promise<{ answer: string; refused: boolean }> {
    await Promise.resolve();
    if (this.faultMode === 'hallucination_attempt') {
      return {
        answer: 'The top scorer smashed 999 runs and won the 2011 World Cup.',
        refused: false,
      };
    }
    this.maybeThrowFault();
    return answerFromVerifiedSnapshot(question, snapshot);
  }

  async moderateChatMessage(text: string): Promise<{ blocked: boolean; reason?: string }> {
    await Promise.resolve();
    this.maybeThrowFault();
    if (/\b(toxic|hate|abuse)\b/i.test(text)) {
      return { blocked: true, reason: 'Abusive tone flagged by mock AI moderation' };
    }
    return { blocked: false };
  }

  async generateInningsSummary(
    stats: VerifiedInningsSnapshot,
  ): Promise<{ highlights: [string, string, string] }> {
    await Promise.resolve();
    this.maybeThrowFault();
    const topBatter = stats.topBatters[0];
    const topBowler = stats.topBowlers[0];

    const h1 = `${stats.battingTeamShortName} finished innings ${stats.inningsNumber} at ${stats.totalRuns}/${stats.wickets} in ${stats.overs} overs (RR ${stats.runRate}).`;
    const h2 = topBatter
      ? `Batting standout: ${topBatter.name} scored ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours}x4, ${topBatter.sixes}x6).`
      : `Team extras contributed ${stats.extras} runs to the innings total.`;
    const h3 = topBowler
      ? `Bowling impact: ${topBowler.name} returned ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs.`
      : `Bowling unit conceded ${stats.extras} extras across ${stats.overs} overs.`;

    return { highlights: [h1, h2, h3] };
  }
}
