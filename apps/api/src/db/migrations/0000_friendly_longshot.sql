CREATE TABLE "admin_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_user_id" uuid NOT NULL,
	"match_id" text,
	"action" text NOT NULL,
	"payload_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ball_commentary" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ball_id" uuid NOT NULL,
	"match_id" text NOT NULL,
	"seq" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"text" text,
	"provider" text,
	"model" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_ball_commentary_status" CHECK ("ball_commentary"."status" IN ('pending', 'generated', 'unavailable_quota', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "balls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"cycle_number" integer NOT NULL,
	"innings_id" uuid NOT NULL,
	"innings_number" integer NOT NULL,
	"seq" integer NOT NULL,
	"over_number" integer NOT NULL,
	"ball_in_over" integer NOT NULL,
	"overs_display" text NOT NULL,
	"batter_id" uuid NOT NULL,
	"non_striker_id" uuid NOT NULL,
	"bowler_id" uuid NOT NULL,
	"runs_total" integer NOT NULL,
	"runs_batter" integer NOT NULL,
	"runs_extras" integer NOT NULL,
	"extra_type" text DEFAULT 'none' NOT NULL,
	"is_legal" boolean NOT NULL,
	"is_wicket" boolean DEFAULT false NOT NULL,
	"wicket_type" text,
	"dismissed_player_id" uuid,
	"score_after" integer NOT NULL,
	"wickets_after" integer NOT NULL,
	"run_rate_after" numeric(5, 2) NOT NULL,
	"source" text DEFAULT 'simulator' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_balls_extra_type" CHECK ("balls"."extra_type" IN ('none', 'wide', 'no_ball', 'bye', 'leg_bye')),
	CONSTRAINT "chk_balls_source" CHECK ("balls"."source" IN ('simulator', 'admin')),
	CONSTRAINT "chk_balls_ball_in_over" CHECK ("balls"."ball_in_over" >= 1),
	CONSTRAINT "chk_balls_over_num" CHECK ("balls"."over_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"user_name" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "innings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"cycle_number" integer NOT NULL,
	"innings_number" integer NOT NULL,
	"batting_team_id" text NOT NULL,
	"bowling_team_id" text NOT NULL,
	"total_runs" integer DEFAULT 0 NOT NULL,
	"wickets" integer DEFAULT 0 NOT NULL,
	"legal_balls" integer DEFAULT 0 NOT NULL,
	"extras" integer DEFAULT 0 NOT NULL,
	"striker_player_id" uuid NOT NULL,
	"non_striker_player_id" uuid NOT NULL,
	"current_bowler_id" uuid NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "chk_innings_num" CHECK ("innings"."innings_number" IN (1, 2)),
	CONSTRAINT "chk_innings_status" CHECK ("innings"."status" IN ('in_progress', 'completed'))
);
--> statement-breakpoint
CREATE TABLE "innings_summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"cycle_number" integer NOT NULL,
	"innings_number" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"highlights_json" jsonb,
	"grounded_stats_json" jsonb NOT NULL,
	"provider" text,
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_innings_summary_status" CHECK ("innings_summaries"."status" IN ('pending', 'generated', 'unavailable_quota', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "leaderboard_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"total_points" integer DEFAULT 0 NOT NULL,
	"exact_hits" integer DEFAULT 0 NOT NULL,
	"adjacent_hits" integer DEFAULT 0 NOT NULL,
	"predictions_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"format" text DEFAULT 'T5' NOT NULL,
	"overs_per_innings" integer DEFAULT 5 NOT NULL,
	"wickets_limit" integer DEFAULT 10 NOT NULL,
	"team_a_id" text NOT NULL,
	"team_b_id" text NOT NULL,
	"status" text DEFAULT 'live' NOT NULL,
	"is_continuous_demo" boolean DEFAULT false NOT NULL,
	"cycle_number" integer DEFAULT 1 NOT NULL,
	"current_innings" integer DEFAULT 1 NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"target_runs" integer,
	"winner_team_id" text,
	"result_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_matches_format" CHECK ("matches"."format" IN ('T5', 'T10', 'T20', 'ODI', 'CUSTOM')),
	CONSTRAINT "chk_matches_overs" CHECK ("matches"."overs_per_innings" BETWEEN 1 AND 50),
	CONSTRAINT "chk_matches_wickets" CHECK ("matches"."wickets_limit" BETWEEN 1 AND 10),
	CONSTRAINT "chk_matches_status" CHECK ("matches"."status" IN ('scheduled', 'live', 'completed')),
	CONSTRAINT "chk_matches_innings" CHECK ("matches"."current_innings" IN (1, 2)),
	CONSTRAINT "chk_matches_seq" CHECK ("matches"."last_seq" >= 0),
	CONSTRAINT "chk_matches_cycle" CHECK ("matches"."cycle_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "moderation_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"text_hash" text NOT NULL,
	"text_excerpt" text NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"detector" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_mod_decision" CHECK ("moderation_records"."decision" IN ('blocked', 'allowed')),
	CONSTRAINT "chk_mod_detector" CHECK ("moderation_records"."detector" IN ('deterministic', 'ai', 'hybrid_fallback'))
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"event_type" text NOT NULL,
	"seq" integer,
	"payload_json" jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_innings_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"innings_id" uuid NOT NULL,
	"match_id" text NOT NULL,
	"cycle_number" integer NOT NULL,
	"innings_number" integer NOT NULL,
	"player_id" uuid NOT NULL,
	"runs_scored" integer DEFAULT 0 NOT NULL,
	"balls_faced" integer DEFAULT 0 NOT NULL,
	"fours" integer DEFAULT 0 NOT NULL,
	"sixes" integer DEFAULT 0 NOT NULL,
	"is_out" boolean DEFAULT false NOT NULL,
	"dismissal_text" text,
	"overs_bowled_balls" integer DEFAULT 0 NOT NULL,
	"runs_conceded" integer DEFAULT 0 NOT NULL,
	"wickets_taken" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"batting_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_players_role" CHECK ("players"."role" IN ('batter', 'bowler', 'allrounder', 'keeper')),
	CONSTRAINT "chk_players_order" CHECK ("players"."batting_order" BETWEEN 1 AND 15)
);
--> statement-breakpoint
CREATE TABLE "prediction_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prediction_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"match_id" text NOT NULL,
	"cycle_number" integer NOT NULL,
	"innings_number" integer NOT NULL,
	"over_number" integer NOT NULL,
	"actual_runs" integer NOT NULL,
	"actual_bucket" text NOT NULL,
	"points_awarded" integer NOT NULL,
	"outcome" text NOT NULL,
	"settled_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_pred_results_bucket" CHECK ("prediction_results"."actual_bucket" IN ('0-5', '6-10', '11+')),
	CONSTRAINT "chk_pred_results_points" CHECK ("prediction_results"."points_awarded" IN (0, 3, 10)),
	CONSTRAINT "chk_pred_results_outcome" CHECK ("prediction_results"."outcome" IN ('exact', 'adjacent', 'miss', 'void'))
);
--> statement-breakpoint
CREATE TABLE "predictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"match_id" text NOT NULL,
	"cycle_number" integer NOT NULL,
	"innings_number" integer NOT NULL,
	"over_number" integer NOT NULL,
	"bucket" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_predictions_bucket" CHECK ("predictions"."bucket" IN ('0-5', '6-10', '11+')),
	CONSTRAINT "chk_predictions_status" CHECK ("predictions"."status" IN ('pending', 'settled', 'void'))
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"match_id" text DEFAULT 'demo' NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"short_name" text NOT NULL,
	"color_hex" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'fan' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_users_role" CHECK ("users"."role" IN ('fan', 'admin'))
);
--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ball_commentary" ADD CONSTRAINT "ball_commentary_ball_id_balls_id_fk" FOREIGN KEY ("ball_id") REFERENCES "public"."balls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ball_commentary" ADD CONSTRAINT "ball_commentary_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_innings_id_innings_id_fk" FOREIGN KEY ("innings_id") REFERENCES "public"."innings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_batter_id_players_id_fk" FOREIGN KEY ("batter_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_non_striker_id_players_id_fk" FOREIGN KEY ("non_striker_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_bowler_id_players_id_fk" FOREIGN KEY ("bowler_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_dismissed_player_id_players_id_fk" FOREIGN KEY ("dismissed_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_batting_team_id_teams_id_fk" FOREIGN KEY ("batting_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_bowling_team_id_teams_id_fk" FOREIGN KEY ("bowling_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_striker_player_id_players_id_fk" FOREIGN KEY ("striker_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_non_striker_player_id_players_id_fk" FOREIGN KEY ("non_striker_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_current_bowler_id_players_id_fk" FOREIGN KEY ("current_bowler_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings_summaries" ADD CONSTRAINT "innings_summaries_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leaderboard_entries" ADD CONSTRAINT "leaderboard_entries_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leaderboard_entries" ADD CONSTRAINT "leaderboard_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_team_a_id_teams_id_fk" FOREIGN KEY ("team_a_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_team_b_id_teams_id_fk" FOREIGN KEY ("team_b_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_winner_team_id_teams_id_fk" FOREIGN KEY ("winner_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_records" ADD CONSTRAINT "moderation_records_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_records" ADD CONSTRAINT "moderation_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_innings_stats" ADD CONSTRAINT "player_innings_stats_innings_id_innings_id_fk" FOREIGN KEY ("innings_id") REFERENCES "public"."innings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_innings_stats" ADD CONSTRAINT "player_innings_stats_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_innings_stats" ADD CONSTRAINT "player_innings_stats_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_results" ADD CONSTRAINT "prediction_results_prediction_id_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."predictions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_results" ADD CONSTRAINT "prediction_results_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_results" ADD CONSTRAINT "prediction_results_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ball_commentary_ball_id" ON "ball_commentary" USING btree ("ball_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_balls_match_seq" ON "balls" USING btree ("match_id","seq");--> statement-breakpoint
CREATE INDEX "idx_balls_replay" ON "balls" USING btree ("match_id","seq");--> statement-breakpoint
CREATE INDEX "idx_balls_over" ON "balls" USING btree ("match_id","cycle_number","innings_number","over_number");--> statement-breakpoint
CREATE INDEX "idx_chat_match_time" ON "chat_messages" USING btree ("match_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_innings_match_cycle_num" ON "innings" USING btree ("match_id","cycle_number","innings_number");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_innings_summary_match_cycle_num" ON "innings_summaries" USING btree ("match_id","cycle_number","innings_number");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_leaderboard_match_user" ON "leaderboard_entries" USING btree ("match_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_leaderboard_rank" ON "leaderboard_entries" USING btree ("match_id","total_points" DESC NULLS LAST,"exact_hits" DESC NULLS LAST,"updated_at");--> statement-breakpoint
CREATE INDEX "idx_outbox_unpublished" ON "outbox_events" USING btree ("id") WHERE "outbox_events"."published_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_player_stats_innings_player" ON "player_innings_stats" USING btree ("innings_id","player_id");--> statement-breakpoint
CREATE INDEX "idx_player_stats_match_cycle" ON "player_innings_stats" USING btree ("match_id","cycle_number","innings_number");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_players_team_order" ON "players" USING btree ("team_id","batting_order");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_prediction_results_pred_id" ON "prediction_results" USING btree ("prediction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_predictions_user_over" ON "predictions" USING btree ("user_id","match_id","cycle_number","innings_number","over_number");--> statement-breakpoint
CREATE INDEX "idx_pred_settle" ON "predictions" USING btree ("match_id","cycle_number","innings_number","over_number","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_push_sub_endpoint" ON "push_subscriptions" USING btree ("endpoint");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_users_email" ON "users" USING btree ("email");