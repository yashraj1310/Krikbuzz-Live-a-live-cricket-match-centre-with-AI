import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { and, asc, eq } from 'drizzle-orm';
import type { MatchFormat } from '@krikbuzz/shared';
import { loadEnv, type AppEnv } from '../config/env.js';
import { createDbConnection, type AppDatabase } from './client.js';
import { innings, matches, playerInningsStats, players, teams, users } from './schema.js';

interface SeedTeam {
  id: string;
  name: string;
  shortName: string;
  colorHex: string;
  country: string;
  players: ReadonlyArray<{
    name: string;
    role: 'batter' | 'bowler' | 'allrounder' | 'keeper';
    battingOrder: number;
    jerseyNumber: number;
    battingStyle: string;
    bowlingStyle: string;
    bioSummary: string;
  }>;
}

const SEED_TEAMS: readonly SeedTeam[] = [
  {
    id: 'ind',
    name: 'India',
    shortName: 'IND',
    colorHex: '#1D4ED8',
    country: 'India',
    players: [
      {
        name: 'R. Sharma',
        role: 'batter',
        battingOrder: 1,
        jerseyNumber: 45,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Opening batter for India in the Krikbuzz Live squad.',
      },
      {
        name: 'S. Gill',
        role: 'batter',
        battingOrder: 2,
        jerseyNumber: 77,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Top-order strokeplayer opening for India.',
      },
      {
        name: 'V. Kohli',
        role: 'batter',
        battingOrder: 3,
        jerseyNumber: 18,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm medium',
        bioSummary: 'No. 3 top-order anchor batter for India.',
      },
      {
        name: 'S. Yadav',
        role: 'batter',
        battingOrder: 4,
        jerseyNumber: 63,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm medium',
        bioSummary: '360-degree middle-order batter in the India squad.',
      },
      {
        name: 'R. Pant',
        role: 'keeper',
        battingOrder: 5,
        jerseyNumber: 17,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Wicketkeeper',
        bioSummary: 'Aggressive left-handed wicketkeeper-batter for India.',
      },
      {
        name: 'H. Pandya',
        role: 'allrounder',
        battingOrder: 6,
        jerseyNumber: 33,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast-medium',
        bioSummary: 'Fast-bowling middle-order all-rounder for India.',
      },
      {
        name: 'R. Jadeja',
        role: 'allrounder',
        battingOrder: 7,
        jerseyNumber: 8,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Slow left-arm orthodox',
        bioSummary: 'Left-arm spin all-rounder for India.',
      },
      {
        name: 'A. Patel',
        role: 'allrounder',
        battingOrder: 8,
        jerseyNumber: 20,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Slow left-arm orthodox',
        bioSummary: 'Bowling all-rounder specializing in accurate left-arm spin.',
      },
      {
        name: 'K. Yadav',
        role: 'bowler',
        battingOrder: 9,
        jerseyNumber: 23,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Left-arm wrist-spin',
        bioSummary: 'Left-arm wrist-spinner attacking through the middle overs.',
      },
      {
        name: 'J. Bumrah',
        role: 'bowler',
        battingOrder: 10,
        jerseyNumber: 93,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast',
        bioSummary: 'Spearhead express fast bowler for India.',
      },
      {
        name: 'M. Siraj',
        role: 'bowler',
        battingOrder: 11,
        jerseyNumber: 73,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast',
        bioSummary: 'New-ball swing and seam bowler for India.',
      },
    ],
  },
  {
    id: 'aus',
    name: 'Australia',
    shortName: 'AUS',
    colorHex: '#EAB308',
    country: 'Australia',
    players: [
      {
        name: 'T. Head',
        role: 'batter',
        battingOrder: 1,
        jerseyNumber: 62,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Explosive left-handed opening batter for Australia.',
      },
      {
        name: 'M. Marsh',
        role: 'allrounder',
        battingOrder: 2,
        jerseyNumber: 8,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm medium-fast',
        bioSummary: 'Power-hitting top-order all-rounder for Australia.',
      },
      {
        name: 'S. Smith',
        role: 'batter',
        battingOrder: 3,
        jerseyNumber: 49,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm legbreak',
        bioSummary: 'Experienced No. 3 batter in the Australia squad.',
      },
      {
        name: 'M. Labuschagne',
        role: 'batter',
        battingOrder: 4,
        jerseyNumber: 9,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm legbreak',
        bioSummary: 'Middle-order batter for Australia.',
      },
      {
        name: 'G. Maxwell',
        role: 'allrounder',
        battingOrder: 5,
        jerseyNumber: 32,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Dynamic white-ball all-rounder for Australia.',
      },
      {
        name: 'M. Stoinis',
        role: 'allrounder',
        battingOrder: 6,
        jerseyNumber: 17,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm medium',
        bioSummary: 'Seam-bowling finishing all-rounder for Australia.',
      },
      {
        name: 'A. Carey',
        role: 'keeper',
        battingOrder: 7,
        jerseyNumber: 4,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Wicketkeeper',
        bioSummary: 'Left-handed wicketkeeper-batter for Australia.',
      },
      {
        name: 'P. Cummins',
        role: 'bowler',
        battingOrder: 8,
        jerseyNumber: 30,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast',
        bioSummary: 'Frontline fast bowler for Australia.',
      },
      {
        name: 'M. Starc',
        role: 'bowler',
        battingOrder: 9,
        jerseyNumber: 56,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Left-arm fast',
        bioSummary: 'Left-arm express pace bowler for Australia.',
      },
      {
        name: 'A. Zampa',
        role: 'bowler',
        battingOrder: 10,
        jerseyNumber: 88,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm legbreak',
        bioSummary: 'Lead wrist-spinner for Australia.',
      },
      {
        name: 'J. Hazlewood',
        role: 'bowler',
        battingOrder: 11,
        jerseyNumber: 38,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Right-arm fast-medium',
        bioSummary: 'Precision seam bowler for Australia.',
      },
    ],
  },
  {
    id: 'eng',
    name: 'England',
    shortName: 'ENG',
    colorHex: '#DC2626',
    country: 'England',
    players: [
      {
        name: 'P. Salt',
        role: 'keeper',
        battingOrder: 1,
        jerseyNumber: 61,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Wicketkeeper',
        bioSummary: 'Attacking top-order keeper-batter for England.',
      },
      {
        name: 'J. Buttler',
        role: 'keeper',
        battingOrder: 2,
        jerseyNumber: 63,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Wicketkeeper',
        bioSummary: 'Explosive wicketkeeper-batter for England.',
      },
      {
        name: 'W. Jacks',
        role: 'allrounder',
        battingOrder: 3,
        jerseyNumber: 85,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Top-order batting all-rounder for England.',
      },
      {
        name: 'J. Root',
        role: 'batter',
        battingOrder: 4,
        jerseyNumber: 66,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Classical middle-order batter for England.',
      },
      {
        name: 'H. Brook',
        role: 'batter',
        battingOrder: 5,
        jerseyNumber: 88,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm medium',
        bioSummary: 'Hard-hitting middle-order batter for England.',
      },
      {
        name: 'L. Livingstone',
        role: 'allrounder',
        battingOrder: 6,
        jerseyNumber: 23,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm legbreak / offbreak',
        bioSummary: 'Dual-spin power all-rounder for England.',
      },
      {
        name: 'S. Curran',
        role: 'allrounder',
        battingOrder: 7,
        jerseyNumber: 58,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Left-arm medium-fast',
        bioSummary: 'Left-arm swing all-rounder for England.',
      },
      {
        name: 'C. Woakes',
        role: 'allrounder',
        battingOrder: 8,
        jerseyNumber: 19,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast-medium',
        bioSummary: 'Seam-bowling all-rounder for England.',
      },
      {
        name: 'A. Rashid',
        role: 'bowler',
        battingOrder: 9,
        jerseyNumber: 95,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm legbreak',
        bioSummary: 'Veteran leg-spinner for England.',
      },
      {
        name: 'J. Archer',
        role: 'bowler',
        battingOrder: 10,
        jerseyNumber: 22,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast',
        bioSummary: 'High-pace strike bowler for England.',
      },
      {
        name: 'M. Wood',
        role: 'bowler',
        battingOrder: 11,
        jerseyNumber: 33,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast',
        bioSummary: 'Express fast bowler for England.',
      },
    ],
  },
  {
    id: 'sa',
    name: 'South Africa',
    shortName: 'SA',
    colorHex: '#15803D',
    country: 'South Africa',
    players: [
      {
        name: 'Q. de Kock',
        role: 'keeper',
        battingOrder: 1,
        jerseyNumber: 12,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Wicketkeeper',
        bioSummary: 'Left-handed opening keeper-batter for South Africa.',
      },
      {
        name: 'R. Hendricks',
        role: 'batter',
        battingOrder: 2,
        jerseyNumber: 17,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Top-order opening batter for South Africa.',
      },
      {
        name: 'A. Markram',
        role: 'allrounder',
        battingOrder: 3,
        jerseyNumber: 4,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Top-order batter and part-time off-spinner for South Africa.',
      },
      {
        name: 'H. Klaasen',
        role: 'keeper',
        battingOrder: 4,
        jerseyNumber: 45,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Wicketkeeper',
        bioSummary: 'Clean-striking middle-order keeper-batter for South Africa.',
      },
      {
        name: 'D. Miller',
        role: 'batter',
        battingOrder: 5,
        jerseyNumber: 10,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Left-handed finisher for South Africa.',
      },
      {
        name: 'T. Stubbs',
        role: 'batter',
        battingOrder: 6,
        jerseyNumber: 30,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm offbreak',
        bioSummary: 'Lower-middle-order power hitter for South Africa.',
      },
      {
        name: 'M. Jansen',
        role: 'allrounder',
        battingOrder: 7,
        jerseyNumber: 70,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Left-arm fast',
        bioSummary: 'Tall left-arm pace all-rounder for South Africa.',
      },
      {
        name: 'K. Maharaj',
        role: 'bowler',
        battingOrder: 8,
        jerseyNumber: 16,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Slow left-arm orthodox',
        bioSummary: 'Control left-arm spinner for South Africa.',
      },
      {
        name: 'K. Rabada',
        role: 'bowler',
        battingOrder: 9,
        jerseyNumber: 25,
        battingStyle: 'Left-hand bat',
        bowlingStyle: 'Right-arm fast',
        bioSummary: 'Lead fast bowler for South Africa.',
      },
      {
        name: 'A. Nortje',
        role: 'bowler',
        battingOrder: 10,
        jerseyNumber: 20,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm fast',
        bioSummary: 'Express pace bowler for South Africa.',
      },
      {
        name: 'T. Shamsi',
        role: 'bowler',
        battingOrder: 11,
        jerseyNumber: 90,
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Left-arm wrist-spin',
        bioSummary: 'Left-arm wrist-spinner for South Africa.',
      },
    ],
  },
];

export function resolveMatchFormat(oversPerInnings: number): MatchFormat {
  if (oversPerInnings === 5) return 'T5';
  if (oversPerInnings === 10) return 'T10';
  if (oversPerInnings === 20) return 'T20';
  if (oversPerInnings === 50) return 'ODI';
  return 'CUSTOM';
}

export async function seedDatabase(db: AppDatabase, env: AppEnv = loadEnv()): Promise<void> {
  const normalizedAdminEmail = env.ADMIN_EMAIL.trim().toLowerCase();
  const adminPasswordHash = await argon2.hash(env.ADMIN_PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  await db.transaction(async (tx) => {
    await tx
      .insert(users)
      .values({
        email: normalizedAdminEmail,
        passwordHash: adminPasswordHash,
        name: env.ADMIN_NAME.trim(),
        role: 'admin',
      })
      .onConflictDoNothing({ target: users.email });

    for (const team of SEED_TEAMS) {
      await tx
        .insert(teams)
        .values({
          id: team.id,
          name: team.name,
          shortName: team.shortName,
          colorHex: team.colorHex,
        })
        .onConflictDoNothing({ target: teams.id });

      for (const player of team.players) {
        await tx
          .insert(players)
          .values({
            teamId: team.id,
            name: player.name,
            role: player.role,
            battingOrder: player.battingOrder,
            country: team.country,
            jerseyNumber: player.jerseyNumber,
            battingStyle: player.battingStyle,
            bowlingStyle: player.bowlingStyle,
            bioSummary: player.bioSummary,
          })
          .onConflictDoUpdate({
            target: [players.teamId, players.battingOrder],
            set: {
              country: team.country,
              jerseyNumber: player.jerseyNumber,
              battingStyle: player.battingStyle,
              bowlingStyle: player.bowlingStyle,
              bioSummary: player.bioSummary,
            },
          });
      }
    }

    const demoFormat = resolveMatchFormat(env.DEMO_OVERS_PER_INNINGS);
    await tx
      .insert(matches)
      .values({
        id: 'demo',
        title: `India vs Australia (${demoFormat} Live Demo)`,
        format: demoFormat,
        oversPerInnings: env.DEMO_OVERS_PER_INNINGS,
        wicketsLimit: 10,
        teamAId: 'ind',
        teamBId: 'aus',
        status: 'live',
        isContinuousDemo: true,
        cycleNumber: 1,
        currentInnings: 1,
        lastSeq: 0,
      })
      .onConflictDoNothing({ target: matches.id });

    const [demoMatch] = await tx.select().from(matches).where(eq(matches.id, 'demo')).limit(1);
    if (!demoMatch) {
      throw new Error('Failed to initialize demo match');
    }

    const existingInnings = await tx
      .select()
      .from(innings)
      .where(
        and(
          eq(innings.matchId, demoMatch.id),
          eq(innings.cycleNumber, demoMatch.cycleNumber),
          eq(innings.inningsNumber, demoMatch.currentInnings),
        ),
      )
      .limit(1);

    if (existingInnings.length === 0) {
      const battingSquad = await tx
        .select()
        .from(players)
        .where(eq(players.teamId, demoMatch.teamAId))
        .orderBy(asc(players.battingOrder));

      const bowlingSquad = await tx
        .select()
        .from(players)
        .where(eq(players.teamId, demoMatch.teamBId))
        .orderBy(asc(players.battingOrder));

      const striker = battingSquad[0];
      const nonStriker = battingSquad[1];
      const openerBowler =
        bowlingSquad.find((p) => p.role === 'bowler') ?? bowlingSquad[bowlingSquad.length - 1];

      if (!striker || !nonStriker || !openerBowler) {
        throw new Error('Seed squads must contain batters and bowlers');
      }

      const [createdInnings] = await tx
        .insert(innings)
        .values({
          matchId: demoMatch.id,
          cycleNumber: demoMatch.cycleNumber,
          inningsNumber: 1,
          battingTeamId: demoMatch.teamAId,
          bowlingTeamId: demoMatch.teamBId,
          strikerPlayerId: striker.id,
          nonStrikerPlayerId: nonStriker.id,
          currentBowlerId: openerBowler.id,
          status: 'in_progress',
        })
        .onConflictDoNothing()
        .returning();

      if (createdInnings) {
        await tx
          .insert(playerInningsStats)
          .values([
            {
              inningsId: createdInnings.id,
              matchId: demoMatch.id,
              cycleNumber: demoMatch.cycleNumber,
              inningsNumber: 1,
              playerId: striker.id,
            },
            {
              inningsId: createdInnings.id,
              matchId: demoMatch.id,
              cycleNumber: demoMatch.cycleNumber,
              inningsNumber: 1,
              playerId: nonStriker.id,
            },
            {
              inningsId: createdInnings.id,
              matchId: demoMatch.id,
              cycleNumber: demoMatch.cycleNumber,
              inningsNumber: 1,
              playerId: openerBowler.id,
            },
          ])
          .onConflictDoNothing();
      }
    }
  });
}

const isDirectEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  const conn = createDbConnection();
  seedDatabase(conn.db)
    .then(() => {
      console.log('Database seeded idempotently.');
    })
    .catch((err: unknown) => {
      console.error('Seed failed:', err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    })
    .finally(async () => {
      await conn.close();
    });
}
