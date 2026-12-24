import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    googleSub: text('google_sub'),
    avatarUrl: text('avatar_url'),
    name: text('name').notNull(),
    role: text('role').notNull().default('fan'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_users_email').on(t.email),
    uniqueIndex('uq_users_google_sub').on(t.googleSub),
    check('chk_users_role', sql`${t.role} IN ('fan', 'admin')`),
  ],
);

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  colorHex: text('color_hex').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const players = pgTable(
  'players',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    teamId: text('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    role: text('role').notNull(),
    battingOrder: integer('batting_order').notNull(),
    country: text('country').notNull().default('International'),
    jerseyNumber: integer('jersey_number'),
    battingStyle: text('batting_style'),
    bowlingStyle: text('bowling_style'),
    bioSummary: text('bio_summary'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_players_team_order').on(t.teamId, t.battingOrder),
    check('chk_players_role', sql`${t.role} IN ('batter', 'bowler', 'allrounder', 'keeper')`),
    check('chk_players_order', sql`${t.battingOrder} BETWEEN 1 AND 15`),
  ],
);

export const matches = pgTable(
  'matches',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    format: text('format').notNull().default('T5'),
    oversPerInnings: integer('overs_per_innings').notNull().default(5),
    wicketsLimit: integer('wickets_limit').notNull().default(10),
    teamAId: text('team_a_id')
      .notNull()
      .references(() => teams.id),
    teamBId: text('team_b_id')
      .notNull()
      .references(() => teams.id),
    status: text('status').notNull().default('live'),
    isContinuousDemo: boolean('is_continuous_demo').notNull().default(false),
    cycleNumber: integer('cycle_number').notNull().default(1),
    currentInnings: integer('current_innings').notNull().default(1),
    lastSeq: integer('last_seq').notNull().default(0),
    targetRuns: integer('target_runs'),
    winnerTeamId: text('winner_team_id').references(() => teams.id),
    resultText: text('result_text'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('chk_matches_format', sql`${t.format} IN ('T5', 'T10', 'T20', 'ODI', 'CUSTOM')`),
    check('chk_matches_overs', sql`${t.oversPerInnings} BETWEEN 1 AND 50`),
    check('chk_matches_wickets', sql`${t.wicketsLimit} BETWEEN 1 AND 10`),
    check('chk_matches_status', sql`${t.status} IN ('scheduled', 'live', 'completed')`),
    check('chk_matches_innings', sql`${t.currentInnings} IN (1, 2)`),
    check('chk_matches_seq', sql`${t.lastSeq} >= 0`),
    check('chk_matches_cycle', sql`${t.cycleNumber} >= 1`),
  ],
);

export const innings = pgTable(
  'innings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    cycleNumber: integer('cycle_number').notNull(),
    inningsNumber: integer('innings_number').notNull(),
    battingTeamId: text('batting_team_id')
      .notNull()
      .references(() => teams.id),
    bowlingTeamId: text('bowling_team_id')
      .notNull()
      .references(() => teams.id),
    totalRuns: integer('total_runs').notNull().default(0),
    wickets: integer('wickets').notNull().default(0),
    legalBalls: integer('legal_balls').notNull().default(0),
    extras: integer('extras').notNull().default(0),
    strikerPlayerId: uuid('striker_player_id')
      .notNull()
      .references(() => players.id),
    nonStrikerPlayerId: uuid('non_striker_player_id')
      .notNull()
      .references(() => players.id),
    currentBowlerId: uuid('current_bowler_id')
      .notNull()
      .references(() => players.id),
    status: text('status').notNull().default('in_progress'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('uq_innings_match_cycle_num').on(t.matchId, t.cycleNumber, t.inningsNumber),
    check('chk_innings_num', sql`${t.inningsNumber} IN (1, 2)`),
    check('chk_innings_status', sql`${t.status} IN ('in_progress', 'completed')`),
  ],
);

export const playerInningsStats = pgTable(
  'player_innings_stats',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    inningsId: uuid('innings_id')
      .notNull()
      .references(() => innings.id, { onDelete: 'cascade' }),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    cycleNumber: integer('cycle_number').notNull(),
    inningsNumber: integer('innings_number').notNull(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    runsScored: integer('runs_scored').notNull().default(0),
    ballsFaced: integer('balls_faced').notNull().default(0),
    fours: integer('fours').notNull().default(0),
    sixes: integer('sixes').notNull().default(0),
    isOut: boolean('is_out').notNull().default(false),
    dismissalText: text('dismissal_text'),
    oversBowledBalls: integer('overs_bowled_balls').notNull().default(0),
    runsConceded: integer('runs_conceded').notNull().default(0),
    wicketsTaken: integer('wickets_taken').notNull().default(0),
  },
  (t) => [
    uniqueIndex('uq_player_stats_innings_player').on(t.inningsId, t.playerId),
    index('idx_player_stats_match_cycle').on(t.matchId, t.cycleNumber, t.inningsNumber),
  ],
);

export const balls = pgTable(
  'balls',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    cycleNumber: integer('cycle_number').notNull(),
    inningsId: uuid('innings_id')
      .notNull()
      .references(() => innings.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(),
    seq: integer('seq').notNull(),
    overNumber: integer('over_number').notNull(),
    ballInOver: integer('ball_in_over').notNull(),
    oversDisplay: text('overs_display').notNull(),
    batterId: uuid('batter_id')
      .notNull()
      .references(() => players.id),
    nonStrikerId: uuid('non_striker_id')
      .notNull()
      .references(() => players.id),
    bowlerId: uuid('bowler_id')
      .notNull()
      .references(() => players.id),
    runsTotal: integer('runs_total').notNull(),
    runsBatter: integer('runs_batter').notNull(),
    runsExtras: integer('runs_extras').notNull(),
    extraType: text('extra_type').notNull().default('none'),
    isLegal: boolean('is_legal').notNull(),
    isWicket: boolean('is_wicket').notNull().default(false),
    wicketType: text('wicket_type'),
    dismissedPlayerId: uuid('dismissed_player_id').references(() => players.id),
    scoreAfter: integer('score_after').notNull(),
    wicketsAfter: integer('wickets_after').notNull(),
    runRateAfter: numeric('run_rate_after', { precision: 5, scale: 2 }).notNull(),
    source: text('source').notNull().default('simulator'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_balls_match_seq').on(t.matchId, t.seq),
    index('idx_balls_replay').on(t.matchId, t.seq),
    index('idx_balls_over').on(t.matchId, t.cycleNumber, t.inningsNumber, t.overNumber),
    check(
      'chk_balls_extra_type',
      sql`${t.extraType} IN ('none', 'wide', 'no_ball', 'bye', 'leg_bye')`,
    ),
    check('chk_balls_source', sql`${t.source} IN ('simulator', 'admin')`),
    check('chk_balls_ball_in_over', sql`${t.ballInOver} >= 1`),
    check('chk_balls_over_num', sql`${t.overNumber} >= 1`),
  ],
);

export const ballCommentary = pgTable(
  'ball_commentary',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ballId: uuid('ball_id')
      .notNull()
      .references(() => balls.id, { onDelete: 'cascade' }),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    status: text('status').notNull().default('pending'),
    text: text('text'),
    provider: text('provider'),
    model: text('model'),
    attempts: integer('attempts').notNull().default(0),
    errorReason: text('error_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_ball_commentary_ball_id').on(t.ballId),
    check(
      'chk_ball_commentary_status',
      sql`${t.status} IN ('pending', 'generated', 'unavailable_quota', 'failed')`,
    ),
  ],
);

export const inningsSummaries = pgTable(
  'innings_summaries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    cycleNumber: integer('cycle_number').notNull(),
    inningsNumber: integer('innings_number').notNull(),
    status: text('status').notNull().default('pending'),
    highlightsJson: jsonb('highlights_json').$type<string[] | null>(),
    groundedStatsJson: jsonb('grounded_stats_json').$type<Record<string, unknown>>().notNull(),
    provider: text('provider'),
    model: text('model'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_innings_summary_match_cycle_num').on(t.matchId, t.cycleNumber, t.inningsNumber),
    check(
      'chk_innings_summary_status',
      sql`${t.status} IN ('pending', 'generated', 'unavailable_quota', 'failed')`,
    ),
  ],
);

export const predictions = pgTable(
  'predictions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    cycleNumber: integer('cycle_number').notNull(),
    inningsNumber: integer('innings_number').notNull(),
    overNumber: integer('over_number').notNull(),
    bucket: text('bucket').notNull(),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_predictions_user_over').on(
      t.userId,
      t.matchId,
      t.cycleNumber,
      t.inningsNumber,
      t.overNumber,
    ),
    index('idx_pred_settle').on(t.matchId, t.cycleNumber, t.inningsNumber, t.overNumber, t.status),
    check('chk_predictions_bucket', sql`${t.bucket} IN ('0-5', '6-10', '11+')`),
    check('chk_predictions_status', sql`${t.status} IN ('pending', 'settled', 'void')`),
  ],
);

export const predictionResults = pgTable(
  'prediction_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    predictionId: uuid('prediction_id')
      .notNull()
      .references(() => predictions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    cycleNumber: integer('cycle_number').notNull(),
    inningsNumber: integer('innings_number').notNull(),
    overNumber: integer('over_number').notNull(),
    actualRuns: integer('actual_runs').notNull(),
    actualBucket: text('actual_bucket').notNull(),
    pointsAwarded: integer('points_awarded').notNull(),
    outcome: text('outcome').notNull(),
    settledAt: timestamp('settled_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_prediction_results_pred_id').on(t.predictionId),
    check('chk_pred_results_bucket', sql`${t.actualBucket} IN ('0-5', '6-10', '11+')`),
    check('chk_pred_results_points', sql`${t.pointsAwarded} IN (0, 3, 10)`),
    check('chk_pred_results_outcome', sql`${t.outcome} IN ('exact', 'adjacent', 'miss', 'void')`),
  ],
);

export const leaderboardEntries = pgTable(
  'leaderboard_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    totalPoints: integer('total_points').notNull().default(0),
    exactHits: integer('exact_hits').notNull().default(0),
    adjacentHits: integer('adjacent_hits').notNull().default(0),
    predictionsCount: integer('predictions_count').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_leaderboard_match_user').on(t.matchId, t.userId),
    index('idx_leaderboard_rank').on(
      t.matchId,
      t.totalPoints.desc(),
      t.exactHits.desc(),
      t.updatedAt.asc(),
    ),
  ],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userName: text('user_name').notNull(),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_chat_match_time').on(t.matchId, t.createdAt.desc())],
);

export const moderationRecords = pgTable(
  'moderation_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    textHash: text('text_hash').notNull(),
    textExcerpt: text('text_excerpt').notNull(),
    decision: text('decision').notNull(),
    reason: text('reason').notNull(),
    detector: text('detector').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('chk_mod_decision', sql`${t.decision} IN ('blocked', 'allowed')`),
    check('chk_mod_detector', sql`${t.detector} IN ('deterministic', 'ai', 'hybrid_fallback')`),
  ],
);

export const adminActions = pgTable('admin_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  adminUserId: uuid('admin_user_id')
    .notNull()
    .references(() => users.id),
  matchId: text('match_id').references(() => matches.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown> | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    matchId: text('match_id')
      .notNull()
      .default('demo')
      .references(() => matches.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_push_sub_endpoint').on(t.endpoint)],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    seq: integer('seq'),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_outbox_unpublished')
      .on(t.id)
      .where(sql`${t.publishedAt} IS NULL`),
  ],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenJti: text('token_jti').notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    deviceLabel: text('device_label').notNull().default('Web Browser'),
    ipAddress: text('ip_address').notNull().default('unknown'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_user_sessions_jti').on(t.tokenJti),
    uniqueIndex('uq_user_sessions_rt_hash').on(t.refreshTokenHash),
    index('idx_user_sessions_user').on(t.userId, t.createdAt.desc()),
  ],
);

export const securityAuditLogs = pgTable(
  'security_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_security_audit_time').on(t.createdAt.desc()),
    index('idx_security_audit_user').on(t.userId, t.createdAt.desc()),
  ],
);

export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_ai_conv_user_match').on(t.userId, t.matchId, t.updatedAt.desc())],
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    grounded: boolean('grounded').notNull().default(true),
    refused: boolean('refused').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_ai_msg_conv_time').on(t.conversationId, t.createdAt.asc()),
    check('chk_ai_msg_role', sql`${t.role} IN ('user', 'assistant')`),
  ],
);
