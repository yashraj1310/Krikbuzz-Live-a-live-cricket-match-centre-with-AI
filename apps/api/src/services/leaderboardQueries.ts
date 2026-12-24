import { asc, desc, eq } from 'drizzle-orm';
import type { LeaderboardRowDto } from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { leaderboardEntries, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { matchExists } from './matchQueries.js';

export async function getMatchLeaderboard(
  db: AppDatabase,
  matchId: string,
  limit = 50,
): Promise<LeaderboardRowDto[]> {
  const exists = await matchExists(db, matchId);
  if (!exists) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
  }

  const rows = await db
    .select({
      userId: leaderboardEntries.userId,
      name: users.name,
      points: leaderboardEntries.totalPoints,
      exactHits: leaderboardEntries.exactHits,
      adjacentHits: leaderboardEntries.adjacentHits,
      predictionsCount: leaderboardEntries.predictionsCount,
    })
    .from(leaderboardEntries)
    .innerJoin(users, eq(users.id, leaderboardEntries.userId))
    .where(eq(leaderboardEntries.matchId, matchId))
    .orderBy(
      desc(leaderboardEntries.totalPoints),
      desc(leaderboardEntries.exactHits),
      asc(leaderboardEntries.updatedAt),
    )
    .limit(limit);

  // Public DTO intentionally omits user emails and private fields
  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.userId,
    name: row.name,
    points: row.points,
    exactHits: row.exactHits,
    adjacentHits: row.adjacentHits,
    predictionsCount: row.predictionsCount,
  }));
}
