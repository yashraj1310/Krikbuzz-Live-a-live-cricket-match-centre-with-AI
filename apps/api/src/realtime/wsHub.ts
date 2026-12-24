import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { extractBearerToken } from '../auth/middleware.js';
import { verifyAccessToken } from '../auth/jwt.js';
import type { AppDatabase } from '../db/client.js';
import { getBallsSince, getMatchSummary, matchExists } from '../services/matchQueries.js';

const MAX_WS_PAYLOAD_BYTES = 4096;
const MAX_WS_PER_IP = 500;
const HEARTBEAT_INTERVAL_MS = 25_000;

interface ClientSession {
  socket: WebSocket;
  matchId: string;
  ip: string;
  mode: 'buffering' | 'live';
  buffer: Array<Record<string, unknown>>;
  lastSentSeq: number;
  isAlive: boolean;
}

export interface WsHubOptions {
  httpServer: HttpServer;
  db: AppDatabase;
  jwtSecret: string;
  allowedOrigins: Set<string>;
}

function rejectUpgrade(socket: Duplex, statusLine: string): void {
  if (!socket.destroyed) {
    socket.write(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }
}

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientSession>>();
  private readonly ipConnections = new Map<string, number>();
  private readonly heartbeatTimer: NodeJS.Timeout;
  private readonly upgradeListener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

  constructor(private readonly options: WsHubOptions) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    });
    this.wss.on('error', () => {
      // Handled per-connection; prevent unhandled EventEmitter crash
    });

    this.upgradeListener = (request, socket, head) => {
      void this.handleUpgrade(request, socket, head);
    };
    this.options.httpServer.on('upgrade', this.upgradeListener);

    this.heartbeatTimer = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const session of room) {
          if (!session.isAlive) {
            session.socket.terminate();
            continue;
          }
          session.isAlive = false;
          if (session.socket.readyState === WebSocket.OPEN) {
            session.socket.ping();
          }
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  private incrementIpCount(ip: string): number {
    const next = (this.ipConnections.get(ip) ?? 0) + 1;
    this.ipConnections.set(ip, next);
    return next;
  }

  private decrementIpCount(ip: string): void {
    const current = this.ipConnections.get(ip) ?? 0;
    if (current <= 1) {
      this.ipConnections.delete(ip);
    } else {
      this.ipConnections.set(ip, current - 1);
    }
  }

  private async handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    let url: URL;
    try {
      url = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }

    if (url.pathname !== '/ws') {
      rejectUpgrade(socket, '404 Not Found');
      return;
    }

    // Validate Origin ONLY when Origin header is present (protects browsers, allows automated CLI clients)
    const originHeader = request.headers.origin;
    if (originHeader !== undefined && !this.options.allowedOrigins.has(originHeader)) {
      rejectUpgrade(socket, '403 Forbidden');
      return;
    }

    // Reject explicitly supplied invalid Authorization headers; allow unauthenticated read-only spectators
    const authHeader = request.headers.authorization;
    if (authHeader !== undefined) {
      const token = extractBearerToken(authHeader);
      if (!token || !verifyAccessToken(token, this.options.jwtSecret)) {
        rejectUpgrade(socket, '401 Unauthorized');
        return;
      }
    }

    const matchId = url.searchParams.get('matchId')?.trim() ?? '';
    if (!matchId) {
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }

    const sinceRaw = url.searchParams.get('since');
    let hasSince = false;
    let sinceSeq = 0;
    if (sinceRaw !== null) {
      if (!/^\d+$/.test(sinceRaw)) {
        rejectUpgrade(socket, '400 Bad Request');
        return;
      }
      hasSince = true;
      sinceSeq = Number.parseInt(sinceRaw, 10);
    }

    const exists = await matchExists(this.options.db, matchId);
    if (!exists) {
      rejectUpgrade(socket, '404 Not Found');
      return;
    }

    const ip = request.socket.remoteAddress ?? 'unknown';
    const currentIpCount = this.ipConnections.get(ip) ?? 0;
    if (currentIpCount >= MAX_WS_PER_IP) {
      rejectUpgrade(socket, '429 Too Many Requests');
      return;
    }

    this.wss.handleUpgrade(request, socket, head, (ws) => {
      void this.onConnection(ws, matchId, ip, hasSince, sinceSeq);
    });
  }

  private async onConnection(
    ws: WebSocket,
    matchId: string,
    ip: string,
    hasSince: boolean,
    sinceSeq: number,
  ): Promise<void> {
    this.incrementIpCount(ip);

    const session: ClientSession = {
      socket: ws,
      matchId,
      ip,
      mode: 'buffering',
      buffer: [],
      lastSentSeq: sinceSeq,
      isAlive: true,
    };

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set<ClientSession>();
      this.rooms.set(matchId, room);
    }
    room.add(session);

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const text =
          typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : '';
        if (Buffer.byteLength(text, 'utf8') > MAX_WS_PAYLOAD_BYTES) {
          ws.close(1009, 'Message too large');
          return;
        }
        const parsed = JSON.parse(text) as { type?: unknown };
        if (parsed && typeof parsed === 'object' && parsed.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
        }
      } catch {
        // Ignore malformed inbound frames safely without crashing server
      }
    });

    const cleanup = () => {
      this.decrementIpCount(session.ip);
      const targetRoom = this.rooms.get(session.matchId);
      if (targetRoom) {
        targetRoom.delete(session);
        if (targetRoom.size === 0) {
          this.rooms.delete(session.matchId);
        }
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    try {
      if (!hasSince) {
        const summary = await getMatchSummary(this.options.db, matchId);
        if (ws.readyState !== WebSocket.OPEN) return;
        session.lastSentSeq = summary.lastSeq;
        ws.send(JSON.stringify({ type: 'snapshot', match: summary }));
      } else {
        const missedBalls = await getBallsSince(this.options.db, matchId, sinceSeq);
        if (ws.readyState !== WebSocket.OPEN) return;
        for (const ball of missedBalls) {
          if (ws.readyState !== WebSocket.OPEN) return;
          ws.send(JSON.stringify(ball));
          session.lastSentSeq = Math.max(session.lastSentSeq, ball.seq);
        }
      }

      // Synchronously drain buffer and flip to live mode in one microtask to prevent gaps/races
      this.flushBufferedEvents(session);
      session.mode = 'live';
    } catch {
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Replay initialization failed');
      }
    }
  }

  private flushBufferedEvents(session: ClientSession): void {
    if (session.socket.readyState !== WebSocket.OPEN || session.buffer.length === 0) {
      session.buffer = [];
      return;
    }

    const ballEvents: Array<{ seq: number; raw: Record<string, unknown> }> = [];
    const otherEvents: Array<Record<string, unknown>> = [];

    for (const item of session.buffer) {
      if (item.type === 'ball' && typeof item.seq === 'number') {
        ballEvents.push({ seq: item.seq, raw: item });
      } else {
        otherEvents.push(item);
      }
    }

    ballEvents.sort((a, b) => a.seq - b.seq);
    for (const ball of ballEvents) {
      if (ball.seq <= session.lastSentSeq) {
        continue; // Deduplicate event already sent via Postgres historical replay
      }
      if (session.socket.readyState !== WebSocket.OPEN) return;
      session.socket.send(JSON.stringify(ball.raw));
      session.lastSentSeq = ball.seq;
    }

    for (const other of otherEvents) {
      if (session.socket.readyState !== WebSocket.OPEN) return;
      session.socket.send(JSON.stringify(other));
    }

    session.buffer = [];
  }

  broadcast(matchId: string, payload: Record<string, unknown>): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    // Pre-serialize once across all LIVE sockets for maximum fan-out efficiency
    const serialized = JSON.stringify(payload);
    const eventSeq =
      payload.type === 'ball' && typeof payload.seq === 'number' ? payload.seq : null;

    for (const session of room) {
      if (session.socket.readyState !== WebSocket.OPEN) continue;

      if (session.mode === 'buffering') {
        session.buffer.push(payload);
        continue;
      }

      if (eventSeq !== null) {
        if (eventSeq <= session.lastSentSeq) continue;
        session.lastSentSeq = eventSeq;
      }

      session.socket.send(serialized);
    }
  }

  getConnectedCount(matchId?: string): number {
    if (matchId) {
      return this.rooms.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    this.options.httpServer.off('upgrade', this.upgradeListener);

    for (const room of this.rooms.values()) {
      for (const session of room) {
        session.socket.close(1001, 'Server shutting down');
      }
    }
    this.rooms.clear();
    this.ipConnections.clear();

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
