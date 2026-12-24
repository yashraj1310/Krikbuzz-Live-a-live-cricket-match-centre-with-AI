import { Redis } from 'ioredis';

const MATCH_CHANNEL_PREFIX = 'krikbuzz:match:';

export function getMatchChannel(matchId: string): string {
  return `${MATCH_CHANNEL_PREFIX}${matchId}`;
}

export async function publishMatchEvent(
  redis: Redis,
  matchId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await redis.publish(getMatchChannel(matchId), JSON.stringify(payload));
}

export interface PubSubSubscriber {
  subRedis: Redis;
  close: () => Promise<void>;
}

export async function createMatchPubSubSubscriber(
  redisUrl: string,
  onEvent: (matchId: string, payload: Record<string, unknown>) => void,
): Promise<PubSubSubscriber> {
  const subRedis = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  });

  subRedis.on('error', (err) => {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[redis-pubsub] error:', err.message);
    }
  });

  subRedis.on('pmessage', (_pattern, channel, message) => {
    if (!channel.startsWith(MATCH_CHANNEL_PREFIX)) return;
    const matchId = channel.slice(MATCH_CHANNEL_PREFIX.length);
    try {
      const parsed = JSON.parse(message) as Record<string, unknown>;
      onEvent(matchId, parsed);
    } catch {
      // Ignore malformed non-JSON messages on pub/sub channel
    }
  });

  await subRedis.psubscribe(`${MATCH_CHANNEL_PREFIX}*`);

  return {
    subRedis,
    close: async () => {
      try {
        await subRedis.punsubscribe(`${MATCH_CHANNEL_PREFIX}*`);
      } catch {
        // Ignore unsubscribe error if closing
      }
      await subRedis.quit();
    },
  };
}
