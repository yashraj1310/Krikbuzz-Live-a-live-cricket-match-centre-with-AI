import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  formatOversDisplay,
  type MatchFormat,
  type PlayerComparisonDto,
  type PlayerFormatStatsDto,
  type PlayerListItemDto,
  type PlayerProfileDto,
  type PlayerRecentInningsDto,
  type PlayerRole,
} from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { innings, matches, playerInningsStats, players, teams } from '../db/schema.js';
import { AppError } from '../lib/errors.js';

export interface SearchPlayersParams {
  q?: string;
  teamId?: string;
  role?: PlayerRole;
  format?: MatchFormat;
  sort?: 'runs' | 'wickets' | 'strike_rate' | 'economy' | 'name';
  page?: number;
  limit?: number;
}

interface RawStatWithFormat {
  playerId: string;
  matchId: string;
  matchTitle: string;
  format: string;
  cycleNumber: number;
  inningsNumber: number;
  runsScored: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissalText: string | null;
  oversBowledBalls: number;
  runsConceded: number;
  wicketsTaken: number;
}

function aggregateFormatStats(
  formatLabel: string,
  rows: readonly RawStatWithFormat[],
): PlayerFormatStatsDto {
  const activeRows = rows.filter((r) => r.ballsFaced > 0 || r.oversBowledBalls > 0 || r.isOut);
  const distinctMatchKeys = new Set(activeRows.map((r) => `${r.matchId}:${r.cycleNumber}`));

  let runs = 0;
  let ballsFaced = 0;
  let highestScore = 0;
  let notOuts = 0;
  let outs = 0;
  let fours = 0;
  let sixes = 0;
  let thirtiesPlus = 0;
  let fifties = 0;
  let battingInnings = 0;

  let wickets = 0;
  let oversBowledBalls = 0;
  let runsConceded = 0;
  let bestWkts = -1;
  let bestRuns = Number.MAX_SAFE_INTEGER;

  for (const r of activeRows) {
    if (r.ballsFaced > 0 || r.runsScored > 0 || r.isOut) {
      battingInnings++;
      runs += r.runsScored;
      ballsFaced += r.ballsFaced;
      if (r.runsScored > highestScore) highestScore = r.runsScored;
      if (r.isOut) {
        outs++;
      } else {
        notOuts++;
      }
      fours += r.fours;
      sixes += r.sixes;
      if (r.runsScored >= 30) thirtiesPlus++;
      if (r.runsScored >= 50) fifties++;
    }

    if (r.oversBowledBalls > 0) {
      wickets += r.wicketsTaken;
      oversBowledBalls += r.oversBowledBalls;
      runsConceded += r.runsConceded;
      if (r.wicketsTaken > bestWkts || (r.wicketsTaken === bestWkts && r.runsConceded < bestRuns)) {
        bestWkts = r.wicketsTaken;
        bestRuns = r.runsConceded;
      }
    }
  }

  const average = outs > 0 ? Number((runs / outs).toFixed(2)) : runs;
  const strikeRate = ballsFaced > 0 ? Number(((runs * 100) / ballsFaced).toFixed(1)) : 0;
  const bowlingAverage = wickets > 0 ? Number((runsConceded / wickets).toFixed(2)) : 0;
  const economy =
    oversBowledBalls > 0 ? Number(((runsConceded * 6) / oversBowledBalls).toFixed(2)) : 0;
  const bestBowling = bestWkts >= 0 ? `${bestWkts}/${bestRuns}` : '—';

  return {
    format: formatLabel,
    matches: distinctMatchKeys.size,
    innings: battingInnings,
    runs,
    ballsFaced,
    highestScore,
    notOuts,
    average,
    strikeRate,
    fours,
    sixes,
    thirtiesPlus,
    fifties,
    wickets,
    oversBowled: formatOversDisplay(oversBowledBalls),
    runsConceded,
    bowlingAverage,
    economy,
    bestBowling,
  };
}

export async function searchPlayers(
  db: AppDatabase,
  params: SearchPlayersParams,
): Promise<{
  players: PlayerListItemDto[];
  total: number;
  page: number;
  limit: number;
}> {
  const playerRows = await db
    .select({
      id: players.id,
      name: players.name,
      teamId: players.teamId,
      teamName: teams.name,
      teamShortName: teams.shortName,
      teamColorHex: teams.colorHex,
      country: players.country,
      role: players.role,
      battingOrder: players.battingOrder,
      jerseyNumber: players.jerseyNumber,
      battingStyle: players.battingStyle,
      bowlingStyle: players.bowlingStyle,
    })
    .from(players)
    .innerJoin(teams, eq(teams.id, players.teamId));

  const qLower = params.q?.trim().toLowerCase() ?? '';
  const filteredPlayers = playerRows.filter((row) => {
    if (params.teamId && row.teamId !== params.teamId) return false;
    if (params.role && row.role !== params.role) return false;
    if (qLower) {
      const hay =
        `${row.name} ${row.teamName} ${row.teamShortName} ${row.country} ${row.role}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  if (filteredPlayers.length === 0) {
    return {
      players: [],
      total: 0,
      page: params.page ?? 1,
      limit: Math.min(params.limit ?? 24, 50),
    };
  }

  const statRows = await db
    .select({
      playerId: playerInningsStats.playerId,
      matchId: playerInningsStats.matchId,
      matchTitle: matches.title,
      format: matches.format,
      cycleNumber: playerInningsStats.cycleNumber,
      inningsNumber: playerInningsStats.inningsNumber,
      runsScored: playerInningsStats.runsScored,
      ballsFaced: playerInningsStats.ballsFaced,
      fours: playerInningsStats.fours,
      sixes: playerInningsStats.sixes,
      isOut: playerInningsStats.isOut,
      dismissalText: playerInningsStats.dismissalText,
      oversBowledBalls: playerInningsStats.oversBowledBalls,
      runsConceded: playerInningsStats.runsConceded,
      wicketsTaken: playerInningsStats.wicketsTaken,
    })
    .from(playerInningsStats)
    .innerJoin(matches, eq(matches.id, playerInningsStats.matchId))
    .where(
      and(
        inArray(
          playerInningsStats.playerId,
          filteredPlayers.map((p) => p.id),
        ),
        ...(params.format ? [eq(matches.format, params.format)] : []),
      ),
    );

  const byPlayer = new Map<string, RawStatWithFormat[]>();
  for (const s of statRows) {
    const list = byPlayer.get(s.playerId) ?? [];
    list.push(s);
    byPlayer.set(s.playerId, list);
  }

  const items: PlayerListItemDto[] = filteredPlayers.map((p) => {
    const stats = aggregateFormatStats(params.format ?? 'ALL', byPlayer.get(p.id) ?? []);
    return {
      id: p.id,
      name: p.name,
      teamId: p.teamId,
      teamName: p.teamName,
      teamShortName: p.teamShortName,
      teamColorHex: p.teamColorHex,
      country: p.country,
      role: p.role as PlayerRole,
      battingOrder: p.battingOrder,
      jerseyNumber: p.jerseyNumber ?? null,
      battingStyle: p.battingStyle ?? null,
      bowlingStyle: p.bowlingStyle ?? null,
      matchesPlayed: stats.matches,
      totalRuns: stats.runs,
      strikeRate: stats.strikeRate,
      highestScore: stats.highestScore,
      totalWickets: stats.wickets,
      economy: stats.economy,
    };
  });

  const sortMode = params.sort ?? 'runs';
  items.sort((a, b) => {
    switch (sortMode) {
      case 'wickets':
        return (
          b.totalWickets - a.totalWickets || a.economy - b.economy || a.name.localeCompare(b.name)
        );
      case 'strike_rate':
        return b.strikeRate - a.strikeRate || b.totalRuns - a.totalRuns;
      case 'economy':
        return (
          (a.economy > 0 ? a.economy : 999) - (b.economy > 0 ? b.economy : 999) ||
          b.totalWickets - a.totalWickets
        );
      case 'name':
        return a.name.localeCompare(b.name);
      case 'runs':
      default:
        return (
          b.totalRuns - a.totalRuns ||
          b.totalWickets - a.totalWickets ||
          a.name.localeCompare(b.name)
        );
    }
  });

  const limit = Math.min(Math.max(params.limit ?? 24, 1), 50);
  const page = Math.max(params.page ?? 1, 1);
  const offset = (page - 1) * limit;

  return {
    players: items.slice(offset, offset + limit),
    total: items.length,
    page,
    limit,
  };
}

export interface PlayerScopeFilter {
  matchId?: string;
  format?: MatchFormat;
}

export async function getPlayerProfile(
  db: AppDatabase,
  playerId: string,
  filter?: PlayerScopeFilter,
): Promise<PlayerProfileDto> {
  const [p] = await db
    .select({
      id: players.id,
      name: players.name,
      teamId: players.teamId,
      teamName: teams.name,
      teamShortName: teams.shortName,
      teamColorHex: teams.colorHex,
      country: players.country,
      role: players.role,
      battingOrder: players.battingOrder,
      jerseyNumber: players.jerseyNumber,
      battingStyle: players.battingStyle,
      bowlingStyle: players.bowlingStyle,
      bioSummary: players.bioSummary,
    })
    .from(players)
    .innerJoin(teams, eq(teams.id, players.teamId))
    .where(eq(players.id, playerId))
    .limit(1);

  if (!p) {
    throw new AppError(404, 'PLAYER_NOT_FOUND', `Player "${playerId}" not found`);
  }

  const statConditions = [eq(playerInningsStats.playerId, playerId)];
  if (filter?.matchId) {
    statConditions.push(eq(playerInningsStats.matchId, filter.matchId));
  }
  if (filter?.format) {
    statConditions.push(eq(matches.format, filter.format));
  }

  const statRows = await db
    .select({
      playerId: playerInningsStats.playerId,
      matchId: playerInningsStats.matchId,
      matchTitle: matches.title,
      format: matches.format,
      cycleNumber: playerInningsStats.cycleNumber,
      inningsNumber: playerInningsStats.inningsNumber,
      runsScored: playerInningsStats.runsScored,
      ballsFaced: playerInningsStats.ballsFaced,
      fours: playerInningsStats.fours,
      sixes: playerInningsStats.sixes,
      isOut: playerInningsStats.isOut,
      dismissalText: playerInningsStats.dismissalText,
      oversBowledBalls: playerInningsStats.oversBowledBalls,
      runsConceded: playerInningsStats.runsConceded,
      wicketsTaken: playerInningsStats.wicketsTaken,
      startedAt: innings.startedAt,
    })
    .from(playerInningsStats)
    .innerJoin(matches, eq(matches.id, playerInningsStats.matchId))
    .innerJoin(innings, eq(innings.id, playerInningsStats.inningsId))
    .where(and(...statConditions))
    .orderBy(desc(innings.startedAt));

  const scopeLabel = filter?.format ?? 'ALL';
  const careerTotals = aggregateFormatStats(scopeLabel, statRows);

  const byFormat = new Map<string, RawStatWithFormat[]>();
  for (const row of statRows) {
    const list = byFormat.get(row.format) ?? [];
    list.push(row);
    byFormat.set(row.format, list);
  }

  const formatBreakdown: PlayerFormatStatsDto[] = Array.from(byFormat.entries())
    .map(([fmt, rows]) => aggregateFormatStats(fmt, rows))
    .filter((item) => item.matches > 0);

  const recentInnings: PlayerRecentInningsDto[] = statRows
    .filter((r) => r.ballsFaced > 0 || r.oversBowledBalls > 0 || r.isOut)
    .slice(0, 10)
    .map((r) => ({
      matchId: r.matchId,
      matchTitle: r.matchTitle,
      format: r.format,
      cycleNumber: r.cycleNumber,
      inningsNumber: r.inningsNumber,
      runsScored: r.runsScored,
      ballsFaced: r.ballsFaced,
      fours: r.fours,
      sixes: r.sixes,
      isOut: r.isOut,
      dismissalText: r.dismissalText ?? null,
      oversBowled: formatOversDisplay(r.oversBowledBalls),
      runsConceded: r.runsConceded,
      wicketsTaken: r.wicketsTaken,
    }));

  const milestones: string[] = [];
  if (careerTotals.fifties > 0) {
    milestones.push(`${careerTotals.fifties} fifty-plus score(s) recorded`);
  }
  if (careerTotals.runs >= 100) {
    milestones.push(`${careerTotals.runs} cumulative Krikbuzz Live runs`);
  }
  if (careerTotals.sixes > 0) {
    milestones.push(`${careerTotals.sixes} maximums (6s) cleared`);
  }
  if (careerTotals.wickets >= 5) {
    milestones.push(`${careerTotals.wickets} wickets claimed (best ${careerTotals.bestBowling})`);
  } else if (careerTotals.wickets > 0) {
    milestones.push(`${careerTotals.wickets} wicket(s) taken (best ${careerTotals.bestBowling})`);
  }

  return {
    id: p.id,
    name: p.name,
    teamId: p.teamId,
    teamName: p.teamName,
    teamShortName: p.teamShortName,
    teamColorHex: p.teamColorHex,
    country: p.country,
    role: p.role as PlayerRole,
    battingOrder: p.battingOrder,
    jerseyNumber: p.jerseyNumber ?? null,
    battingStyle: p.battingStyle ?? null,
    bowlingStyle: p.bowlingStyle ?? null,
    bioSummary: p.bioSummary ?? null,
    matchesPlayed: careerTotals.matches,
    totalRuns: careerTotals.runs,
    strikeRate: careerTotals.strikeRate,
    highestScore: careerTotals.highestScore,
    totalWickets: careerTotals.wickets,
    economy: careerTotals.economy,
    careerTotals,
    formatBreakdown,
    recentInnings,
    milestones,
    dataProvenanceNote: filter?.matchId
      ? `Stats computed strictly from persisted PostgreSQL deliveries for match "${filter.matchId}".`
      : filter?.format
        ? `Stats computed strictly from persisted ${filter.format} PostgreSQL deliveries.`
        : 'All match statistics are computed directly from persisted Krikbuzz Live PostgreSQL deliveries. Historical international career records are intentionally omitted unless an external cricket data feed is configured.',
  };
}

export async function comparePlayers(
  db: AppDatabase,
  ids: readonly string[],
  filter?: PlayerScopeFilter,
): Promise<PlayerComparisonDto> {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length < 2 || uniqueIds.length > 4) {
    throw new AppError(
      400,
      'INVALID_COMPARISON',
      'Select between 2 and 4 distinct players to compare',
    );
  }

  let matchScope: PlayerComparisonDto['matchScope'] = null;
  if (filter?.matchId) {
    const [m] = await db
      .select({
        id: matches.id,
        title: matches.title,
        format: matches.format,
        isContinuousDemo: matches.isContinuousDemo,
      })
      .from(matches)
      .where(eq(matches.id, filter.matchId))
      .limit(1);
    if (!m) {
      throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${filter.matchId}" not found`);
    }
    matchScope = {
      matchId: m.id,
      matchTitle: m.title,
      format: m.format as MatchFormat,
      isContinuousDemo: m.isContinuousDemo,
    };
  }

  const compared = await Promise.all(uniqueIds.map((id) => getPlayerProfile(db, id, filter)));
  return {
    players: compared,
    matchScope,
    formatFilter: filter?.format ?? null,
  };
}
