import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { MATCH_FORMATS, PLAYER_ROLES } from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { comparePlayers, getPlayerProfile, searchPlayers } from '../services/playerQueries.js';

export interface PlayerRouteDeps {
  db: AppDatabase;
}

const searchQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  teamId: z.string().trim().max(20).optional(),
  role: z.enum(PLAYER_ROLES).optional(),
  format: z.enum(MATCH_FORMATS).optional(),
  sort: z.enum(['runs', 'wickets', 'strike_rate', 'economy', 'name']).optional(),
  page: z.coerce.number().int().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

const compareQuerySchema = z.object({
  ids: z
    .string()
    .transform((raw) =>
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    )
    .pipe(z.array(z.uuid()).min(2).max(4)),
  matchId: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'Invalid matchId format')
    .optional(),
  format: z.enum(MATCH_FORMATS).optional(),
});

const playerIdParamSchema = z.object({
  id: z.uuid('Invalid player ID'),
});

export function createPlayerRoutes(deps: PlayerRouteDeps): FastifyPluginAsync {
  return async (fastify) => {
    await Promise.resolve();

    fastify.get('/api/players', async (request, reply) => {
      const query = searchQuerySchema.parse(request.query);
      const result = await searchPlayers(deps.db, query);
      return reply.status(200).send(result);
    });

    fastify.get('/api/players/compare', async (request, reply) => {
      const query = compareQuerySchema.parse(request.query);
      const comparison = await comparePlayers(deps.db, query.ids, {
        matchId: query.matchId,
        format: query.format,
      });
      return reply.status(200).send(comparison);
    });

    fastify.get<{ Params: { id: string } }>('/api/players/:id', async (request, reply) => {
      const { id } = playerIdParamSchema.parse(request.params);
      const player = await getPlayerProfile(deps.db, id);
      return reply.status(200).send({ player });
    });
  };
}
