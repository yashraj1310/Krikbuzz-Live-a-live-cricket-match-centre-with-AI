export const USER_ROLES = ['fan', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const MATCH_FORMATS = ['T5', 'T10', 'T20', 'ODI', 'CUSTOM'] as const;
export type MatchFormat = (typeof MATCH_FORMATS)[number];

export const FORMAT_DEFAULT_OVERS: Record<Exclude<MatchFormat, 'CUSTOM'>, number> = {
  T5: 5,
  T10: 10,
  T20: 20,
  ODI: 50,
};

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'] as const;
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export const EXTRA_TYPES = ['none', 'wide', 'no_ball', 'bye', 'leg_bye'] as const;
export type ExtraType = (typeof EXTRA_TYPES)[number];

export const COMMENTARY_STATUSES = ['pending', 'generated', 'unavailable_quota', 'failed'] as const;
export type CommentaryStatus = (typeof COMMENTARY_STATUSES)[number];

export const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'run_out', 'stumped'] as const;
export type WicketType = (typeof WICKET_TYPES)[number];
