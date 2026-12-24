import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import {
  createPredictionSchema,
  type PredictionBucket,
  type UserPredictionDto,
} from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { balls, innings, matches, predictionResults, predictions } from '../db/schema.js';
import { AppError, isPgErrorCode } from '../lib/errors.js';
import { getMatchLeaderboard } from '../services/leaderboardQueries.js';
import { matchExists } from '../services/matchQueries.js';

export interface PredictionRouteDeps {
  db: AppDatabase;
  authenticate: preHandlerHookHandler;
}

export function createPredictionRoutes(deps: PredictionRouteDeps): FastifyPluginAsync {
  return async (fastify) => {
    await Promise.resolve();

    fastify.post<{ Params: { id: string } }>(
      '/api/matches/:id/predictions',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const input = createPredictionSchema.parse(request.body);
        const matchId = request.params.id;

        const created = await deps.db.transaction(async (tx) => {
          // Lock match row cleanly against concurrent bowlDelivery transitions
          const [matchRow] = await tx
            .select()
            .from(matches)
            .where(eq(matches.id, matchId))
            .for('share');

          if (!matchRow) {
            throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
          }

          if (matchRow.status === 'completed') {
            throw new AppError(409, 'MATCH_COMPLETED', 'Match has already completed');
          }

          if (input.over > matchRow.oversPerInnings) {
            throw new AppError(
              400,
              'INVALID_OVER',
              `Over ${input.over} exceeds match limit of ${matchRow.oversPerInnings} overs`,
            );
          }

          if (input.innings < matchRow.currentInnings) {
            throw new AppError(
              409,
              'INNINGS_ENDED',
              `Innings ${input.innings} has already concluded`,
            );
          }

          if (input.innings === matchRow.currentInnings) {
            const [activeInnings] = await tx
              .select()
              .from(innings)
              .where(
                and(
                  eq(innings.matchId, matchRow.id),
                  eq(innings.cycleNumber, matchRow.cycleNumber),
                  eq(innings.inningsNumber, matchRow.currentInnings),
                ),
              )
              .limit(1);

            if (!activeInnings) {
              throw new AppError(500, 'INNINGS_MISSING', 'Active innings record not found');
            }

            if (activeInnings.status === 'completed') {
              throw new AppError(409, 'INNINGS_ENDED', 'Current innings has already ended');
            }

            const currentOver = Math.floor(activeInnings.legalBalls / 6) + 1;
            if (input.over < currentOver) {
              throw new AppError(409, 'OVER_LOCKED', `Over ${input.over} has already concluded`);
            }

            if (input.over === currentOver) {
              const [ballCountRow] = await tx
                .select({ cnt: sql<number>`COUNT(*)::int` })
                .from(balls)
                .where(
                  and(eq(balls.inningsId, activeInnings.id), eq(balls.overNumber, currentOver)),
                );

              if ((ballCountRow?.cnt ?? 0) > 0) {
                throw new AppError(
                  409,
                  'OVER_LOCKED',
                  `Predictions for innings ${input.innings} over ${input.over} are locked because the over has started`,
                );
              }
            }
          }

          try {
            const [inserted] = await tx
              .insert(predictions)
              .values({
                userId: authUser.id,
                matchId: matchRow.id,
                cycleNumber: matchRow.cycleNumber,
                inningsNumber: input.innings,
                overNumber: input.over,
                bucket: input.bucket,
                status: 'pending',
              })
              .returning();

            if (!inserted) {
              throw new AppError(500, 'PREDICTION_CREATE_FAILED', 'Unable to save prediction');
            }
            return inserted;
          } catch (err) {
            if (isPgErrorCode(err, '23505')) {
              throw new AppError(
                409,
                'DUPLICATE_PREDICTION',
                'You have already submitted a prediction for this over',
              );
            }
            throw err;
          }
        });

        return reply.status(201).send({
          prediction: {
            id: created.id,
            matchId: created.matchId,
            cycleNumber: created.cycleNumber,
            innings: created.inningsNumber,
            over: created.overNumber,
            bucket: created.bucket as PredictionBucket,
            status: created.status,
            createdAt: created.createdAt.toISOString(),
          },
        });
      },
    );

    fastify.get<{ Params: { id: string } }>(
      '/api/matches/:id/predictions',
      { preHandler: [deps.authenticate] },
      async (request, reply) => {
        const authUser = request.authUser;
        if (!authUser) {
          throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
        }

        const exists = await matchExists(deps.db, request.params.id);
        if (!exists) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${request.params.id}" not found`);
        }

        const rows = await deps.db
          .select({
            id: predictions.id,
            matchId: predictions.matchId,
            cycleNumber: predictions.cycleNumber,
            innings: predictions.inningsNumber,
            over: predictions.overNumber,
            bucket: predictions.bucket,
            status: predictions.status,
            createdAt: predictions.createdAt,
            actualRuns: predictionResults.actualRuns,
            actualBucket: predictionResults.actualBucket,
            pointsAwarded: predictionResults.pointsAwarded,
            outcome: predictionResults.outcome,
          })
          .from(predictions)
          .leftJoin(predictionResults, eq(predictionResults.predictionId, predictions.id))
          .where(
            and(eq(predictions.matchId, request.params.id), eq(predictions.userId, authUser.id)),
          )
          .orderBy(desc(predictions.createdAt))
          .limit(50);

        const list: UserPredictionDto[] = rows.map((r) => ({
          id: r.id,
          matchId: r.matchId,
          cycleNumber: r.cycleNumber,
          innings: r.innings,
          over: r.over,
          bucket: r.bucket as PredictionBucket,
          status: r.status as UserPredictionDto['status'],
          actualRuns: r.actualRuns ?? null,
          actualBucket: (r.actualBucket as PredictionBucket | null) ?? null,
          pointsAwarded: r.pointsAwarded ?? null,
          outcome: (r.outcome as UserPredictionDto['outcome']) ?? null,
          createdAt: r.createdAt.toISOString(),
        }));

        return reply.status(200).send({ predictions: list });
      },
    );

    fastify.get<{ Params: { id: string } }>(
      '/api/matches/:id/leaderboard',
      async (request, reply) => {
        const leaderboard = await getMatchLeaderboard(deps.db, request.params.id);
        return reply.status(200).send({ leaderboard });
      },
    );
  };
}
