import Peer, { DataConnection } from 'peerjs';
import {
  applyGameAction,
  ChatMessage,
  chooseBotAction,
  clampWallsEach,
  createNextRoundState,
  createPlayerStateFromSeat,
  GameAction,
  GameMode,
  GameSnapshot,
  getBoardSize,
  getLegalMoves,
  getSeatConfigs,
  MODE_INFO,
  PlayerState,
  recordRoundResignWin,
  SeriesTarget,
  TurnTimerOption,
  WallOrientation,
} from '../../shared/gameEngine';

const PEER_PREFIX = 'neverfear-barrier-';
const BOT_NAMES = ['Vex', 'Kira', 'Nova', 'Zed', 'Astra', 'Rune'];
const MAX_CHAT_HISTORY = 60;

// PeerJS REPLACES its default ICE servers when `config` is passed, so preserve
// PeerJS's built-in global TURN relays (eu-0/us-0) alongside fast multi-provider
// STUN servers so 3-4 friends across Wi-Fi and mobile NATs can connect reliably.
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  {
    urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
    username: 'peerjs',
    credential: 'peerjsp',
  },
];

const PEER_RTC_CONFIG: RTCConfiguration = {
  iceServers: ICE_SERVERS,
  iceCandidatePoolSize: 10,
};

const HOST_KEEPALIVE_MS = 10_000;
const GUEST_PING_MS = 10_000;
const MAX_SAME_HOST_RECONNECTS = 2;

export type P2PEvent =
  | { type: 'status'; status: 'idle' | 'connecting' | 'connected' | 'error' }
  | { type: 'room:joined'; state: GameSnapshot; playerId: string; playerToken: string; chat: ChatMessage[]; isHost: boolean }
  | { type: 'room:state'; state: GameSnapshot }
  | { type: 'room:left' }
  | { type: 'room:kicked'; message: string }
  | { type: 'room:notice'; message: string }
  | { type: 'chat:message'; message: ChatMessage }
  | { type: 'error'; message: string; code?: string; roomCode?: string };

type EventHandler = (ev: P2PEvent) => void;

function randomBytesHex(len: number): string {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${randomBytesHex(4)}-${randomBytesHex(2)}-${randomBytesHex(2)}-${randomBytesHex(6)}`;
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[arr[i] % alphabet.length];
  }
  return out;
}

function peerIdForRoom(code: string, epoch = 0): string {
  const base = `${PEER_PREFIX}${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  return epoch > 0 ? `${base}-m${epoch}` : base;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashPasscode(passcode: string, salt?: string): Promise<{ hash: string; salt: string }> {
  const usedSalt = salt ?? randomBytesHex(16);
  const enc = new TextEncoder().encode(`${usedSalt}:${passcode}`);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { hash, salt: usedSalt };
}

function isValidMode(val: unknown): val is GameMode {
  return val === '1v1' || val === '1v1v1v1' || val === 'teams';
}

function isValidTimer(val: unknown): val is TurnTimerOption {
  return val === 0 || val === 30 || val === 60;
}

function isValidSeriesTarget(val: unknown): val is SeriesTarget {
  return val === 1 || val === 2;
}

interface HostRoomState {
  state: GameSnapshot;
  passcodeHash: string | null;
  passcodeSalt: string | null;
  tokens: Map<string, string>; // playerId -> secret token
  conns: Map<string, DataConnection>; // playerId -> WebRTC DataConnection
  connToPlayer: Map<DataConnection, string>;
  lastChatAt: Map<string, number>;
  chat: ChatMessage[];
  botTimer: number | null;
  turnTimer: number | null;
  botCounter: number;
  hostPlayerId: string;
  hostToken: string;
  acceptingMigrations: boolean;
}

export class BarrierP2PClient {
  private peer: Peer | null = null;
  private hostRoom: HostRoomState | null = null;
  private guestConn: DataConnection | null = null;
  private myPlayerId = '';
  private myToken = '';
  private myName = '';
  private isHostMode = false;
  private lastGuestState: GameSnapshot | null = null;
  private lastGuestChat: ChatMessage[] = [];
  private isMigrating = false;
  private intentionalLeave = false;
  private guestEpoch = 0;
  private sameHostReconnectAttempts = 0;
  private hostKeepaliveTimer: number | null = null;
  private hostReconnectTimer: number | null = null;
  private hostReconnectAttempts = 0;
  private guestPingTimer: number | null = null;
  private guestRetryTimer: number | null = null;
  private guestActionSeq = 0;
  private lobbyGraceTimers = new Map<string, number>();
  private lifecycleBound = false;
  private handlers = new Set<EventHandler>();
  public status: 'idle' | 'connecting' | 'connected' | 'error' = 'idle';

  private onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.ensureHostSignalingAlive();
    }
  };

  private onBrowserOnline = () => {
    this.ensureHostSignalingAlive();
  };

  private bindHostLifecycle() {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;
    window.addEventListener('online', this.onBrowserOnline);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.hostKeepaliveTimer = window.setInterval(() => {
      this.ensureHostSignalingAlive();
    }, HOST_KEEPALIVE_MS);
  }

  private unbindHostLifecycle() {
    if (this.hostKeepaliveTimer !== null) {
      window.clearInterval(this.hostKeepaliveTimer);
      this.hostKeepaliveTimer = null;
    }
    if (this.hostReconnectTimer !== null) {
      window.clearTimeout(this.hostReconnectTimer);
      this.hostReconnectTimer = null;
    }
    this.hostReconnectAttempts = 0;
    if (!this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = false;
    window.removeEventListener('online', this.onBrowserOnline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private clearGuestTimers() {
    if (this.guestPingTimer !== null) {
      window.clearInterval(this.guestPingTimer);
      this.guestPingTimer = null;
    }
    if (this.guestRetryTimer !== null) {
      window.clearTimeout(this.guestRetryTimer);
      this.guestRetryTimer = null;
    }
  }

  private clearLobbyGraceTimer(playerId?: string) {
    if (playerId !== undefined) {
      const t = this.lobbyGraceTimers.get(playerId);
      if (t !== undefined) {
        window.clearTimeout(t);
        this.lobbyGraceTimers.delete(playerId);
      }
      return;
    }
    for (const t of this.lobbyGraceTimers.values()) {
      window.clearTimeout(t);
    }
    this.lobbyGraceTimers.clear();
  }

  private ensureHostSignalingAlive() {
    if (!this.isHostMode || !this.hostRoom || !this.peer) return;
    const peer = this.peer;
    if (peer.destroyed || !peer.disconnected) return;
    this.scheduleHostReconnect(peer);
  }

  private scheduleHostReconnect(peer: Peer) {
    if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
    if (this.hostReconnectTimer !== null) return;
    const delay = Math.min(8000, 1200 * Math.pow(1.6, this.hostReconnectAttempts));
    this.hostReconnectAttempts = Math.min(this.hostReconnectAttempts + 1, 6);
    this.hostReconnectTimer = window.setTimeout(() => {
      this.hostReconnectTimer = null;
      if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
      try {
        peer.reconnect();
      } catch {
        // retry on next keepalive tick
      }
    }, delay);
  }

  private attachHostConnection(conn: DataConnection) {
    conn.on('data', (raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const msg = raw as Record<string, unknown>;
      if (msg.type === 'ping') {
        this.sendConn(conn, { type: 'pong', t: msg.t });
        return;
      }
      void this.handleIncomingOnHost(conn, msg);
    });
    conn.on('error', () => {
      // Never let a single flaky guest connection disrupt the host or other friends
    });
    conn.on('close', () => {
      const room = this.hostRoom;
      if (!room) return;
      const pid = room.connToPlayer.get(conn);
      if (!pid) return;
      room.connToPlayer.delete(conn);
      // Only mark guest offline if this closing socket is still their active socket
      if (room.conns.get(pid) === conn) {
        this.removeGuestFromRoom(room, pid, false);
      }
    });
  }

  public onEvent(handler: EventHandler): () => void {
    this.handlers.add(handler);
    handler({ type: 'status', status: this.status });
    return () => {
      this.handlers.delete(handler);
    };
  }

  private emit(ev: P2PEvent) {
    if (ev.type === 'status') this.status = ev.status;
    for (const h of this.handlers) {
      h(ev);
    }
  }

  private teardown(preserveGuestSnapshot = false) {
    this.guestActionSeq++;
    this.unbindHostLifecycle();
    this.clearGuestTimers();
    this.clearLobbyGraceTimer();
    if (this.hostRoom) {
      this.clearHostTimers(this.hostRoom);
      for (const conn of this.hostRoom.conns.values()) {
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
      this.hostRoom = null;
    }
    if (this.guestConn) {
      try {
        this.guestConn.close();
      } catch {
        // ignore
      }
      this.guestConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.isHostMode = false;
    if (!preserveGuestSnapshot) {
      this.myPlayerId = '';
      this.myToken = '';
      this.lastGuestState = null;
      this.lastGuestChat = [];
      this.isMigrating = false;
      this.guestEpoch = 0;
      this.sameHostReconnectAttempts = 0;
    }
  }

  private clearHostTimers(room: HostRoomState) {
    if (room.botTimer !== null) {
      window.clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.turnTimer !== null) {
      window.clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
  }

  private sendConn(conn: DataConnection, payload: Record<string, unknown>) {
    if (conn.open) {
      try {
        conn.send(payload);
      } catch {
        // ignore closed channel write race
      }
      return;
    }
    // Queue message until the DataChannel flips open so host replies never drop
    let sent = false;
    const onOpen = () => {
      if (sent) return;
      sent = true;
      try {
        conn.send(payload);
      } catch {
        // ignore
      }
    };
    conn.once('open', onOpen);
  }

  private broadcastRoom(room: HostRoomState, payload: Record<string, unknown>) {
    if (payload.type === 'room:state') {
      this.emit({ type: 'room:state', state: payload.state as GameSnapshot });
    } else if (payload.type === 'chat:message') {
      this.emit({ type: 'chat:message', message: payload.message as ChatMessage });
    }
    for (const conn of room.conns.values()) {
      this.sendConn(conn, payload);
    }
  }

  private pushSystemMessage(room: HostRoomState, text: string) {
    const msg: ChatMessage = {
      id: makeUuid(),
      senderId: 'system',
      senderName: 'System',
      color: '#94A3B8',
      text,
      timestamp: Date.now(),
      isSystem: true,
    };
    room.chat.push(msg);
    if (room.chat.length > MAX_CHAT_HISTORY) {
      room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
    }
    this.broadcastRoom(room, { type: 'chat:message', message: msg });
  }

  private findFirstOpenSeatIndex(state: GameSnapshot): number | null {
    const configs = getSeatConfigs(state.mode);
    const taken = new Set(state.players.map((p) => p.seatIndex));
    for (const cfg of configs) {
      if (!taken.has(cfg.seatIndex)) return cfg.seatIndex;
    }
    return null;
  }

  private rebuildSeatsForMode(room: HostRoomState, mode: GameMode) {
    const configs = getSeatConfigs(mode);
    const defaultWalls = MODE_INFO[mode].wallsEach;
    const humans = [...room.state.players].filter((p) => !p.isBot).sort((a, b) => a.seatIndex - b.seatIndex);
    const bots = [...room.state.players].filter((p) => p.isBot).sort((a, b) => a.seatIndex - b.seatIndex);
    const kept = [...humans, ...bots].slice(0, configs.length);

    const nextPlayers: PlayerState[] = kept.map((p, idx) =>
      createPlayerStateFromSeat(configs[idx], {
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        isHost: p.id === room.hostPlayerId,
        connected: p.isBot ? true : p.id === room.hostPlayerId || room.conns.has(p.id),
        mode,
        wallsEach: defaultWalls,
      })
    );

    room.state = {
      ...room.state,
      mode,
      boardSize: getBoardSize(mode),
      wallsEach: defaultWalls,
      players: nextPlayers,
      walls: [],
      activeSeat: 0,
      turnNumber: 1,
      winnerSeat: null,
      winnerTeam: null,
      winReason: null,
      roundNumber: 1,
      seriesWins: {},
      seriesComplete: false,
      turnDeadline: null,
      lastAction: null,
      phase: 'lobby',
    };
  }

  private startRound(room: HostRoomState, resetSeries: boolean) {
    this.clearHostTimers(room);
    room.state = createNextRoundState(room.state, resetSeries);
    // Re-verify live connection flags
    room.state = {
      ...room.state,
      players: room.state.players.map((p) => ({
        ...p,
        isHost: p.id === room.hostPlayerId,
        connected: p.isBot ? true : p.id === room.hostPlayerId || room.conns.has(p.id),
      })),
    };
    this.broadcastRoom(room, { type: 'room:state', state: room.state });
    this.scheduleHostHooks(room);
  }

  private scheduleHostHooks(room: HostRoomState) {
    this.clearHostTimers(room);
    if (room.state.phase !== 'playing') return;

    const active = room.state.players.find((p) => p.seatIndex === room.state.activeSeat);
    if (!active) return;

    if (active.isBot) {
      room.botTimer = window.setTimeout(() => {
        room.botTimer = null;
        if (!this.hostRoom || this.hostRoom !== room || room.state.phase !== 'playing') return;
        const curr = room.state.players.find((p) => p.seatIndex === room.state.activeSeat);
        if (!curr || !curr.isBot) return;

        const action = chooseBotAction(room.state, curr.seatIndex);
        const res = applyGameAction(room.state, curr.seatIndex, action);
        if (res.ok) {
          room.state = res.state;
          this.broadcastRoom(room, { type: 'room:state', state: room.state });
          if (room.state.phase === 'finished') {
            const w = room.state.players.find((p) => p.seatIndex === room.state.winnerSeat);
            this.pushSystemMessage(
              room,
              room.state.winnerTeam
                ? `Team ${room.state.winnerTeam === 'ember' ? 'Ember' : 'Tide'} wins round ${room.state.roundNumber ?? 1}!`
                : `${w?.name ?? 'Player'} wins round ${room.state.roundNumber ?? 1}!`
            );
          } else {
            this.scheduleHostHooks(room);
          }
        }
      }, 680);
      return;
    }

    if (room.state.turnTimerSec > 0 && room.state.turnDeadline) {
      const delay = Math.max(250, room.state.turnDeadline - Date.now());
      room.turnTimer = window.setTimeout(() => {
        room.turnTimer = null;
        if (!this.hostRoom || this.hostRoom !== room || room.state.phase !== 'playing') return;
        const curr = room.state.players.find((p) => p.seatIndex === room.state.activeSeat);
        if (!curr) return;

        const legal = getLegalMoves(
          curr.seatIndex,
          room.state.players,
          room.state.walls,
          room.state.boardSize ?? getBoardSize(room.state.mode)
        );
        if (legal.length === 0) return;

        const chosen = legal[Math.floor(Math.random() * legal.length)];
        const res = applyGameAction(room.state, curr.seatIndex, { type: 'move', to: chosen });
        if (res.ok) {
          room.state = {
            ...res.state,
            lastAction: {
              type: 'timeout',
              seatIndex: curr.seatIndex,
              from: curr.pos,
              to: chosen,
              timestamp: Date.now(),
            },
          };
          this.pushSystemMessage(room, `${curr.name} ran out of time and moved automatically.`);
          this.broadcastRoom(room, { type: 'room:state', state: room.state });
          if (room.state.phase === 'playing') {
            this.scheduleHostHooks(room);
          }
        }
      }, delay);
    }
  }

  private getAuthenticatedPlayer(room: HostRoomState, playerId: unknown, playerToken: unknown): PlayerState | null {
    if (typeof playerId !== 'string' || typeof playerToken !== 'string') return null;
    const expected = room.tokens.get(playerId);
    // Allow tokenless seat claim strictly during an unprompted failover migration window
    if (!expected) {
      if (room.acceptingMigrations) {
        const candidate = room.state.players.find((p) => p.id === playerId && !p.isBot && p.id !== room.hostPlayerId);
        if (candidate) {
          room.tokens.set(playerId, playerToken);
          return candidate;
        }
      }
      return null;
    }
    if (!timingSafeEqualStr(playerToken, expected)) return null;
    return room.state.players.find((p) => p.id === playerId) ?? null;
  }

  private removeGuestFromRoom(room: HostRoomState, playerId: string, voluntary: boolean) {
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) return;

    this.clearLobbyGraceTimer(playerId);

    const conn = room.conns.get(playerId);
    if (conn) {
      room.connToPlayer.delete(conn);
      room.conns.delete(playerId);
    }

    if (room.state.phase === 'playing') {
      if (voluntary) {
        room.tokens.delete(playerId);
        room.state = {
          ...room.state,
          players: room.state.players.map((p) =>
            p.id === playerId
              ? {
                  ...p,
                  isBot: true,
                  connected: true,
                  name: `${p.name.replace(/\s*\(Bot\)$/i, '')} (Bot)`,
                }
              : p
          ),
        };
        this.pushSystemMessage(room, `${player.name} left — a bot took over their seat.`);
        this.broadcastRoom(room, { type: 'room:state', state: room.state });
        this.scheduleHostHooks(room);
      } else {
        room.state = {
          ...room.state,
          players: room.state.players.map((p) =>
            p.id === playerId ? { ...p, connected: false } : p
          ),
        };
        this.broadcastRoom(room, { type: 'room:state', state: room.state });
      }
      return;
    }

    if (!voluntary && room.state.phase === 'lobby') {
      // Hold seat + token briefly so a transient WebRTC blip lets them seamlessly rejoin
      room.state = {
        ...room.state,
        players: room.state.players.map((p) =>
          p.id === playerId ? { ...p, connected: false } : p
        ),
      };
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      const timer = window.setTimeout(() => {
        this.lobbyGraceTimers.delete(playerId);
        if (this.hostRoom !== room || room.state.phase !== 'lobby' || room.conns.has(playerId)) return;
        const stillThere = room.state.players.find((p) => p.id === playerId);
        if (!stillThere) return;
        room.tokens.delete(playerId);
        room.state = {
          ...room.state,
          players: room.state.players.filter((p) => p.id !== playerId),
        };
        this.pushSystemMessage(room, `${stillThere.name} left the lobby.`);
        this.broadcastRoom(room, { type: 'room:state', state: room.state });
      }, 15_000);
      this.lobbyGraceTimers.set(playerId, timer);
      return;
    }

    room.tokens.delete(playerId);
    room.state = {
      ...room.state,
      players: room.state.players.filter((p) => p.id !== playerId),
    };
    this.pushSystemMessage(room, `${player.name} left the lobby.`);
    this.broadcastRoom(room, { type: 'room:state', state: room.state });
  }

  private async handleIncomingOnHost(conn: DataConnection | null, msg: Record<string, unknown>) {
    const room = this.hostRoom;
    if (!room) return;
    const type = msg.type;
    if (typeof type !== 'string') return;

    const replyError = (message: string, code?: string, roomCode?: string) => {
      if (conn) {
        this.sendConn(conn, { type: 'error', message, code, roomCode });
      } else {
        this.emit({ type: 'error', message, code, roomCode });
      }
    };

    if (type === 'room:join' && conn) {
      // Check seamless reconnect or host-migration rejoin
      if (typeof msg.playerId === 'string' && typeof msg.playerToken === 'string') {
        const existing = this.getAuthenticatedPlayer(room, msg.playerId, msg.playerToken);
        if (existing) {
          this.clearLobbyGraceTimer(existing.id);
          const prevConn = room.conns.get(existing.id);
          if (prevConn && prevConn !== conn) {
            room.connToPlayer.delete(prevConn);
            try {
              prevConn.close();
            } catch {
              // ignore
            }
          }
          room.state = {
            ...room.state,
            players: room.state.players.map((p) =>
              p.id === existing.id ? { ...p, connected: true } : p
            ),
          };
          room.conns.set(existing.id, conn);
          room.connToPlayer.set(conn, existing.id);
          this.sendConn(conn, {
            type: 'room:joined',
            state: room.state,
            playerId: existing.id,
            playerToken: msg.playerToken,
            chat: room.chat,
          });
          this.broadcastRoom(room, { type: 'room:state', state: room.state });
          return;
        }
      }

      if (room.state.phase !== 'lobby') {
        replyError('This match has already started.', 'GAME_STARTED');
        return;
      }

      const passcodeRaw = sanitizeText(msg.passcode, 16);
      if (room.passcodeHash && room.passcodeSalt) {
        if (!passcodeRaw) {
          replyError('Enter the lobby passcode to join.', 'PASSCODE_REQUIRED', room.state.roomCode);
          return;
        }
        const check = await hashPasscode(passcodeRaw, room.passcodeSalt);
        if (!timingSafeEqualStr(check.hash, room.passcodeHash)) {
          replyError('Incorrect passcode. Please try again.', 'WRONG_PASSCODE', room.state.roomCode);
          return;
        }
      }

      const openSeat = this.findFirstOpenSeatIndex(room.state);
      if (openSeat === null) {
        const max = MODE_INFO[room.state.mode].maxPlayers;
        replyError(
          room.state.mode === '1v1'
            ? `This 1v1 lobby is full (${max}/${max}). Ask the host to switch mode to 1v1v1v1 or 2v2 Teams!`
            : `This lobby is already full (${max}/${max}).`,
          'ROOM_FULL'
        );
        return;
      }

      const playerName = sanitizeText(msg.playerName, 20) || `Player ${room.state.players.length + 1}`;
      const seatCfg = getSeatConfigs(room.state.mode).find((s) => s.seatIndex === openSeat)!;
      const playerId = makeUuid();
      const playerToken = randomBytesHex(20);
      const wallsEach = clampWallsEach(room.state.wallsEach, room.state.mode);

      const newPlayer = createPlayerStateFromSeat(seatCfg, {
        id: playerId,
        name: playerName,
        isBot: false,
        isHost: false,
        connected: true,
        mode: room.state.mode,
        wallsEach,
      });

      room.tokens.set(playerId, playerToken);
      room.conns.set(playerId, conn);
      room.connToPlayer.set(conn, playerId);
      room.state = {
        ...room.state,
        players: [...room.state.players, newPlayer].sort((a, b) => a.seatIndex - b.seatIndex),
      };

      this.sendConn(conn, {
        type: 'room:joined',
        state: room.state,
        playerId,
        playerToken,
        chat: room.chat,
      });
      this.pushSystemMessage(room, `${playerName} joined the lobby.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    const actor = this.getAuthenticatedPlayer(room, msg.playerId, msg.playerToken);
    if (!actor) {
      replyError('Session expired. Please rejoin the lobby.');
      return;
    }

    if (type === 'room:leave') {
      if (actor.id === room.hostPlayerId) {
        this.leaveRoom();
      } else {
        this.removeGuestFromRoom(room, actor.id, true);
        if (conn) this.sendConn(conn, { type: 'room:left' });
      }
      return;
    }

    if (type === 'chat:send') {
      const now = Date.now();
      const last = room.lastChatAt.get(actor.id) ?? 0;
      if (now - last < 300) return;
      room.lastChatAt.set(actor.id, now);
      const text = sanitizeText(msg.text, 220);
      if (!text) return;
      const chatMsg: ChatMessage = {
        id: makeUuid(),
        senderId: actor.id,
        senderName: actor.name,
        color: actor.color,
        text,
        timestamp: now,
      };
      room.chat.push(chatMsg);
      if (room.chat.length > MAX_CHAT_HISTORY) {
        room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
      }
      this.broadcastRoom(room, { type: 'chat:message', message: chatMsg });
      return;
    }

    if (type === 'lobby:mode') {
      if (!actor.isHost || room.state.phase !== 'lobby' || !isValidMode(msg.mode)) return;
      this.rebuildSeatsForMode(room, msg.mode);
      this.pushSystemMessage(room, `Mode changed to ${MODE_INFO[msg.mode].label}.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:timer') {
      if (!actor.isHost || room.state.phase !== 'lobby' || !isValidTimer(msg.turnTimerSec)) return;
      room.state = { ...room.state, turnTimerSec: msg.turnTimerSec };
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:series') {
      if (!actor.isHost || room.state.phase !== 'lobby' || !isValidSeriesTarget(msg.seriesTarget)) return;
      room.state = { ...room.state, seriesTarget: msg.seriesTarget };
      this.pushSystemMessage(
        room,
        msg.seriesTarget === 2 ? 'Series format set to Best of 3.' : 'Series format set to Single Match.'
      );
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:rename') {
      if (room.state.phase !== 'lobby') return;
      const nextName = sanitizeText(msg.name, 20);
      if (!nextName || nextName === actor.name) return;
      const oldName = actor.name;
      if (actor.id === this.myPlayerId) this.myName = nextName;
      room.state = {
        ...room.state,
        players: room.state.players.map((p) => (p.id === actor.id ? { ...p, name: nextName } : p)),
      };
      this.pushSystemMessage(room, `${oldName} changed their name to ${nextName}.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:walls') {
      if (!actor.isHost || room.state.phase !== 'lobby') return;
      const wallsEach = clampWallsEach(msg.wallsEach, room.state.mode);
      room.state = {
        ...room.state,
        wallsEach,
        players: room.state.players.map((p) => ({ ...p, wallsLeft: wallsEach })),
      };
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:add_bot') {
      if (!actor.isHost || room.state.phase !== 'lobby') return;
      const openSeat = this.findFirstOpenSeatIndex(room.state);
      if (openSeat === null) return;
      const seatCfg = getSeatConfigs(room.state.mode).find((s) => s.seatIndex === openSeat)!;
      const botName = `${BOT_NAMES[room.botCounter % BOT_NAMES.length]} (Bot)`;
      room.botCounter++;
      const bot = createPlayerStateFromSeat(seatCfg, {
        id: `bot-${makeUuid()}`,
        name: botName,
        isBot: true,
        isHost: false,
        connected: true,
        mode: room.state.mode,
        wallsEach: clampWallsEach(room.state.wallsEach, room.state.mode),
      });
      room.state = {
        ...room.state,
        players: [...room.state.players, bot].sort((a, b) => a.seatIndex - b.seatIndex),
      };
      this.pushSystemMessage(room, `${botName} added to the match.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:fill_bots') {
      if (!actor.isHost || room.state.phase !== 'lobby') return;
      const wallsEach = clampWallsEach(room.state.wallsEach, room.state.mode);
      const added: string[] = [];
      let nextPlayers = [...room.state.players];
      while (true) {
        const taken = new Set(nextPlayers.map((p) => p.seatIndex));
        const openCfg = getSeatConfigs(room.state.mode).find((c) => !taken.has(c.seatIndex));
        if (!openCfg) break;
        const botName = `${BOT_NAMES[room.botCounter % BOT_NAMES.length]} (Bot)`;
        room.botCounter++;
        nextPlayers.push(
          createPlayerStateFromSeat(openCfg, {
            id: `bot-${makeUuid()}`,
            name: botName,
            isBot: true,
            isHost: false,
            connected: true,
            mode: room.state.mode,
            wallsEach,
          })
        );
        added.push(botName);
      }
      if (added.length === 0) return;
      room.state = {
        ...room.state,
        players: nextPlayers.sort((a, b) => a.seatIndex - b.seatIndex),
      };
      this.pushSystemMessage(room, `Filled ${added.length} open ${added.length === 1 ? 'seat' : 'seats'} with bots.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:remove_player') {
      if (!actor.isHost || room.state.phase !== 'lobby') return;
      const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
      const target = room.state.players.find((p) => p.id === targetId);
      if (!target || target.id === actor.id) return;
      if (!target.isBot) {
        this.clearLobbyGraceTimer(target.id);
        const targetConn = room.conns.get(target.id);
        if (targetConn) {
          this.sendConn(targetConn, { type: 'room:kicked', message: 'You were removed from the lobby by the host.' });
          room.connToPlayer.delete(targetConn);
          room.conns.delete(target.id);
          window.setTimeout(() => {
            try {
              targetConn.close();
            } catch {
              // ignore
            }
          }, 100);
        }
        room.tokens.delete(target.id);
      }
      room.state = {
        ...room.state,
        players: room.state.players.filter((p) => p.id !== targetId),
      };
      this.pushSystemMessage(room, `${target.name} was removed from the lobby.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:swap_seat') {
      if (!actor.isHost || room.state.phase !== 'lobby') return;
      const seatA = Number(msg.seatA);
      const seatB = Number(msg.seatB);
      const configs = getSeatConfigs(room.state.mode);
      const cfgA = configs.find((c) => c.seatIndex === seatA);
      const cfgB = configs.find((c) => c.seatIndex === seatB);
      if (!cfgA || !cfgB || seatA === seatB) return;

      const wallsEach = clampWallsEach(room.state.wallsEach, room.state.mode);
      const nextPlayers = room.state.players
        .map((p) => {
          if (p.seatIndex === seatA) {
            return createPlayerStateFromSeat(cfgB, {
              id: p.id,
              name: p.name,
              isBot: p.isBot,
              isHost: p.isHost,
              connected: p.connected,
              mode: room.state.mode,
              wallsEach,
            });
          }
          if (p.seatIndex === seatB) {
            return createPlayerStateFromSeat(cfgA, {
              id: p.id,
              name: p.name,
              isBot: p.isBot,
              isHost: p.isHost,
              connected: p.connected,
              mode: room.state.mode,
              wallsEach,
            });
          }
          return p;
        })
        .sort((a, b) => a.seatIndex - b.seatIndex);

      room.state = { ...room.state, players: nextPlayers };
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:start') {
      if (!actor.isHost || room.state.phase !== 'lobby') return;
      const required = MODE_INFO[room.state.mode].maxPlayers;
      if (room.state.players.length < required) {
        replyError(`Need ${required} players (or add bots) to start ${MODE_INFO[room.state.mode].label}.`);
        return;
      }
      this.startRound(room, true);
      this.pushSystemMessage(room, 'Match started! Race to your opposite edge.');
      return;
    }

    if (type === 'game:action') {
      const rawAction = msg.action as Record<string, unknown> | undefined;
      if (!rawAction || typeof rawAction !== 'object') return;
      let action: GameAction | null = null;
      if (rawAction.type === 'move' && rawAction.to && typeof rawAction.to === 'object') {
        const to = rawAction.to as Record<string, unknown>;
        if (Number.isInteger(to.r) && Number.isInteger(to.c)) {
          action = { type: 'move', to: { r: Number(to.r), c: Number(to.c) } };
        }
      } else if (rawAction.type === 'wall') {
        const o = rawAction.o as WallOrientation;
        if (Number.isInteger(rawAction.r) && Number.isInteger(rawAction.c) && (o === 'h' || o === 'v')) {
          action = { type: 'wall', r: Number(rawAction.r), c: Number(rawAction.c), o };
        }
      }
      if (!action) {
        replyError('Invalid move payload.');
        return;
      }

      const result = applyGameAction(room.state, actor.seatIndex, action);
      if (!result.ok) {
        replyError(result.message);
        return;
      }
      room.state = result.state;
      this.broadcastRoom(room, { type: 'room:state', state: room.state });

      if (room.state.phase === 'finished') {
        this.clearHostTimers(room);
        const w = room.state.players.find((p) => p.seatIndex === room.state.winnerSeat);
        this.pushSystemMessage(
          room,
          room.state.winnerTeam
            ? `Team ${room.state.winnerTeam === 'ember' ? 'Ember' : 'Tide'} wins round ${room.state.roundNumber ?? 1}!`
            : `${w?.name ?? actor.name} wins round ${room.state.roundNumber ?? 1}!`
        );
      } else {
        this.scheduleHostHooks(room);
      }
      return;
    }

    if (type === 'game:next_round') {
      if (!actor.isHost) {
        replyError('Only the host can start the next round.');
        return;
      }
      this.startRound(room, false);
      this.pushSystemMessage(room, `Round ${room.state.roundNumber ?? 1} started!`);
      return;
    }

    if (type === 'game:restart') {
      if (!actor.isHost) {
        replyError('Only the host can start a rematch.');
        return;
      }
      this.startRound(room, true);
      this.pushSystemMessage(room, 'New match started!');
      return;
    }

    if (type === 'game:to_lobby') {
      if (!actor.isHost) return;
      this.clearHostTimers(room);
      this.rebuildSeatsForMode(room, room.state.mode);
      this.pushSystemMessage(room, 'Returned to lobby.');
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'game:resign') {
      if (room.state.phase !== 'playing') return;
      this.clearHostTimers(room);
      room.state = recordRoundResignWin(room.state, actor);
      this.pushSystemMessage(room, `${actor.name} resigned.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
    }
  }

  private promoteSelfToHost(
    snapshot: GameSnapshot,
    chat: ChatMessage[],
    oldHostId: string,
    nextEpoch: number,
    handedTokens?: Array<[string, string]>
  ) {
    const myId = this.myPlayerId;
    const myToken = this.myToken;
    const roomCode = snapshot.roomCode;

    // Convert departing host into a bot so the match continues smoothly
    const nextPlayers = snapshot.players.map((p) => {
      if (p.id === oldHostId) {
        return {
          ...p,
          isHost: false,
          isBot: true,
          connected: true,
          name: `${p.name.replace(/\s*\(Bot\)$/i, '')} (Bot)`,
        };
      }
      if (p.id === myId) {
        return { ...p, isHost: true, connected: true };
      }
      return { ...p, isHost: false };
    });

    const migratedState: GameSnapshot = {
      ...snapshot,
      migrationEpoch: nextEpoch,
      players: nextPlayers,
    };

    this.teardown(true);
    this.emit({ type: 'status', status: 'connecting' });
    this.emit({ type: 'room:notice', message: 'Host left — you are now hosting the match!' });

    const peer = new Peer(peerIdForRoom(roomCode, nextEpoch), {
      config: PEER_RTC_CONFIG,
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.hostReconnectAttempts = 0;
      if (this.hostReconnectTimer !== null) {
        window.clearTimeout(this.hostReconnectTimer);
        this.hostReconnectTimer = null;
      }
      // PeerJS emits 'open' again after peer.reconnect() — never wipe the live room!
      if (this.hostRoom) {
        this.emit({ type: 'status', status: 'connected' });
        return;
      }

      const tokens = new Map<string, string>(handedTokens ?? []);
      tokens.set(myId, myToken);
      tokens.delete(oldHostId);

      const room: HostRoomState = {
        state: migratedState,
        passcodeHash: null,
        passcodeSalt: null,
        tokens,
        conns: new Map(),
        connToPlayer: new Map(),
        lastChatAt: new Map(),
        chat: [...chat],
        botTimer: null,
        turnTimer: null,
        botCounter: 1,
        hostPlayerId: myId,
        hostToken: myToken,
        acceptingMigrations: true,
      };
      // Close automatic tokenless claim window after 15 seconds
      window.setTimeout(() => {
        if (this.hostRoom === room) room.acceptingMigrations = false;
      }, 15_000);

      this.hostRoom = room;
      this.isHostMode = true;
      this.isMigrating = false;
      this.bindHostLifecycle();

      this.emit({ type: 'status', status: 'connected' });
      this.emit({ type: 'room:state', state: room.state });
      this.pushSystemMessage(room, `${nextPlayers.find((p) => p.id === myId)?.name ?? 'New host'} took over as host.`);
      this.scheduleHostHooks(room);
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      this.attachHostConnection(conn);
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;
      this.scheduleHostReconnect(peer);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      // Once hosting is live, never tear down the room or kick connected players
      if (this.hostRoom) {
        if (
          err.type === 'network' ||
          err.type === 'socket-error' ||
          err.type === 'socket-closed' ||
          err.type === 'server-error' ||
          err.type === 'disconnected'
        ) {
          this.scheduleHostReconnect(peer);
        }
        return;
      }
      this.isMigrating = false;
      this.teardown();
      this.emit({ type: 'status', status: 'error' });
      this.emit({ type: 'room:kicked', message: 'Host migration failed. Please create a new lobby.' });
    });
  }

  private attemptFailoverMigration(explicitNewHostId?: string, explicitEpoch?: number, handedTokens?: Array<[string, string]>) {
    if (this.isMigrating || !this.lastGuestState) {
      this.teardown();
      this.emit({ type: 'room:kicked', message: 'Disconnected from the host lobby.' });
      return;
    }

    const snapshot = this.lastGuestState;
    const oldHost = snapshot.players.find((p) => p.isHost);
    if (!oldHost || (snapshot.phase !== 'playing' && snapshot.phase !== 'finished')) {
      this.teardown();
      this.emit({ type: 'room:kicked', message: 'The host closed the lobby.' });
      return;
    }

    const survivingHumans = snapshot.players
      .filter((p) => !p.isBot && p.id !== oldHost.id && p.connected !== false)
      .sort((a, b) => a.seatIndex - b.seatIndex);

    if (survivingHumans.length === 0) {
      this.teardown();
      this.emit({ type: 'room:kicked', message: 'Host left the match.' });
      return;
    }

    const chosenHostId = explicitNewHostId ?? survivingHumans[0].id;
    const nextEpoch = explicitEpoch ?? (snapshot.migrationEpoch ?? 0) + 1;
    this.isMigrating = true;

    if (chosenHostId === this.myPlayerId) {
      this.promoteSelfToHost(snapshot, this.lastGuestChat, oldHost.id, nextEpoch, handedTokens);
      return;
    }

    // Other surviving guests wait briefly then connect to the new host's deterministic peer ID
    const newHostName = snapshot.players.find((p) => p.id === chosenHostId)?.name ?? 'next player';
    this.emit({ type: 'room:notice', message: `Host disconnected — reconnecting to ${newHostName}...` });
    const savedId = this.myPlayerId;
    const savedToken = this.myToken;
    const savedName = this.myName;
    const roomCode = snapshot.roomCode;

    this.teardown(true);
    this.guestRetryTimer = window.setTimeout(() => {
      this.guestRetryTimer = null;
      this.isMigrating = false;
      this.joinRoom({
        roomCode,
        playerName: savedName,
        passcode: '',
        playerId: savedId,
        playerToken: savedToken,
        epoch: nextEpoch,
      });
    }, 1100);
  }

  public async createRoom(
    opts: {
      playerName: string;
      roomName: string;
      mode: GameMode;
      passcode: string;
      turnTimerSec: TurnTimerOption;
      seriesTarget?: SeriesTarget;
      wallsEach?: number;
    },
    attempt = 0
  ) {
    this.intentionalLeave = false;
    this.teardown();
    this.emit({ type: 'status', status: 'connecting' });

    const roomCode = generateRoomCode();
    const hostPeerId = peerIdForRoom(roomCode, 0);
    const playerName = sanitizeText(opts.playerName, 20) || 'Host';
    const roomName = sanitizeText(opts.roomName, 32) || `${playerName}'s ${MODE_INFO[opts.mode].shortLabel} Room`;
    const passcodeRaw = sanitizeText(opts.passcode, 16);
    const hashed = passcodeRaw ? await hashPasscode(passcodeRaw) : null;
    const seriesTarget: SeriesTarget = opts.seriesTarget ?? 1;
    const wallsEach = opts.wallsEach !== undefined ? clampWallsEach(opts.wallsEach, opts.mode) : MODE_INFO[opts.mode].wallsEach;

    const peer = new Peer(hostPeerId, {
      config: PEER_RTC_CONFIG,
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.hostReconnectAttempts = 0;
      if (this.hostReconnectTimer !== null) {
        window.clearTimeout(this.hostReconnectTimer);
        this.hostReconnectTimer = null;
      }
      // CRITICAL: PeerJS fires 'open' again after peer.reconnect() (e.g. tab resume).
      // Preserve the live lobby, host identity, and all connected friends!
      if (this.hostRoom) {
        this.emit({ type: 'status', status: 'connected' });
        return;
      }

      const hostPlayerId = makeUuid();
      const hostToken = randomBytesHex(20);
      const seat = getSeatConfigs(opts.mode)[0];
      const hostPlayer = createPlayerStateFromSeat(seat, {
        id: hostPlayerId,
        name: playerName,
        isBot: false,
        isHost: true,
        connected: true,
        mode: opts.mode,
        wallsEach,
      });

      const room: HostRoomState = {
        state: {
          roomCode,
          roomName,
          hasPasscode: Boolean(hashed),
          mode: opts.mode,
          boardSize: getBoardSize(opts.mode),
          wallsEach,
          phase: 'lobby',
          turnTimerSec: opts.turnTimerSec,
          turnDeadline: null,
          players: [hostPlayer],
          walls: [],
          activeSeat: 0,
          turnNumber: 1,
          winnerSeat: null,
          winnerTeam: null,
          winReason: null,
          seriesTarget,
          roundNumber: 1,
          seriesWins: {},
          seriesComplete: false,
          migrationEpoch: 0,
          lastAction: null,
        },
        passcodeHash: hashed?.hash ?? null,
        passcodeSalt: hashed?.salt ?? null,
        tokens: new Map([[hostPlayerId, hostToken]]),
        conns: new Map(),
        connToPlayer: new Map(),
        lastChatAt: new Map(),
        chat: [],
        botTimer: null,
        turnTimer: null,
        botCounter: 0,
        hostPlayerId,
        hostToken,
        acceptingMigrations: false,
      };

      this.hostRoom = room;
      this.isHostMode = true;
      this.myPlayerId = hostPlayerId;
      this.myToken = hostToken;
      this.myName = playerName;
      this.bindHostLifecycle();

      this.emit({ type: 'status', status: 'connected' });
      this.emit({
        type: 'room:joined',
        state: room.state,
        playerId: hostPlayerId,
        playerToken: hostToken,
        chat: room.chat,
        isHost: true,
      });
      this.pushSystemMessage(room, `${playerName} created the lobby. Share code ${roomCode} with friends!`);
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      this.attachHostConnection(conn);
    });

    // Keep signaling socket alive so late-joining 2nd/3rd/4th friends always find this host
    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;
      this.scheduleHostReconnect(peer);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      // Once the lobby is open, never tear it down on transient or per-peer errors
      if (this.hostRoom) {
        if (
          err.type === 'network' ||
          err.type === 'socket-error' ||
          err.type === 'socket-closed' ||
          err.type === 'server-error' ||
          err.type === 'disconnected'
        ) {
          this.scheduleHostReconnect(peer);
        }
        return;
      }
      if (err.type === 'unavailable-id' && attempt < 4) {
        this.teardown();
        void this.createRoom(opts, attempt + 1);
        return;
      }
      this.teardown();
      this.emit({ type: 'status', status: 'idle' });
      this.emit({
        type: 'error',
        message: 'Could not open peer-to-peer lobby. Check your connection and try again.',
      });
    });
  }

  public joinRoom(opts: {
    roomCode: string;
    playerName: string;
    passcode: string;
    playerId?: string;
    playerToken?: string;
    epoch?: number;
  }) {
    const cleanCode = sanitizeText(opts.roomCode, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) {
      this.emit({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'Enter a valid room code.' });
      return;
    }

    const isReconnect = Boolean(opts.playerId && opts.playerToken);
    const targetEpoch = opts.epoch ?? 0;
    this.intentionalLeave = false;
    this.teardown(isReconnect);
    this.guestEpoch = targetEpoch;
    this.myName = sanitizeText(opts.playerName, 20) || 'Player';
    this.emit({ type: 'status', status: 'connecting' });

    const seq = this.guestActionSeq;
    const peer = new Peer({
      config: PEER_RTC_CONFIG,
    });
    this.peer = peer;

    let settled = false;
    let joinedAcked = false;
    let attemptId = 0;
    let unavailableRetries = 0;
    let signalingRetries = 0;
    let channelRetries = 0;
    let pendingConnectWhenOpen = false;
    let timeoutId: number | null = null;
    let retryTimerId: number | null = null;

    const clearTimers = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (retryTimerId !== null) {
        window.clearTimeout(retryTimerId);
        retryTimerId = null;
      }
    };

    const startGuestPing = (conn: DataConnection) => {
      if (this.guestPingTimer !== null) {
        window.clearInterval(this.guestPingTimer);
      }
      this.guestPingTimer = window.setInterval(() => {
        if (this.guestConn !== conn || !conn.open) return;
        try {
          conn.send({ type: 'ping', t: Date.now() });
        } catch {
          // ignore
        }
      }, GUEST_PING_MS);
    };

    const scheduleReconnectAttempt = (delayMs: number, notice?: string) => {
      if (settled || joinedAcked || this.peer !== peer || this.guestActionSeq !== seq) return;
      if (retryTimerId !== null) return;
      if (notice) this.emit({ type: 'room:notice', message: notice });
      retryTimerId = window.setTimeout(() => {
        retryTimerId = null;
        if (settled || joinedAcked || this.peer !== peer || this.guestActionSeq !== seq) return;
        connectToHost();
      }, delayMs);
    };

    const failJoin = (message: string, code?: string) => {
      if (settled || this.guestActionSeq !== seq) return;
      settled = true;
      clearTimers();
      if (isReconnect && this.lastGuestState) {
        this.attemptFailoverMigration();
        return;
      }
      this.teardown();
      this.emit({ type: 'status', status: 'idle' });
      this.emit({ type: 'error', code, message });
    };

    const handleUnexpectedDisconnect = () => {
      if (this.intentionalLeave || this.isMigrating || this.guestActionSeq !== seq) return;
      clearTimers();
      if (this.guestPingTimer !== null) {
        window.clearInterval(this.guestPingTimer);
        this.guestPingTimer = null;
      }
      if (this.lastGuestState && this.sameHostReconnectAttempts < MAX_SAME_HOST_RECONNECTS) {
        this.sameHostReconnectAttempts++;
        const savedId = this.myPlayerId;
        const savedToken = this.myToken;
        const savedName = this.myName;
        const roomCode = this.lastGuestState.roomCode;
        const epoch = this.guestEpoch;
        this.emit({ type: 'room:notice', message: 'Connection blinked — rejoining host...' });
        this.teardown(true);
        this.guestRetryTimer = window.setTimeout(() => {
          this.guestRetryTimer = null;
          if (this.intentionalLeave || this.isMigrating) return;
          this.joinRoom({
            roomCode,
            playerName: savedName,
            passcode: sanitizeText(opts.passcode, 16),
            playerId: savedId,
            playerToken: savedToken,
            epoch,
          });
        }, 900 * this.sameHostReconnectAttempts);
        return;
      }
      this.attemptFailoverMigration();
    };

    const connectToHost = () => {
      if (settled || joinedAcked || this.peer !== peer || peer.destroyed || this.guestActionSeq !== seq) return;

      // Never call peer.connect() while disconnected — wait for peer.on('open') after reconnect()
      if (peer.disconnected || !peer.open) {
        pendingConnectWhenOpen = true;
        if (peer.disconnected) {
          try {
            peer.reconnect();
          } catch {
            // ignore
          }
        }
        return;
      }

      pendingConnectWhenOpen = false;
      const myAttempt = ++attemptId;

      if (this.guestConn) {
        const old = this.guestConn;
        this.guestConn = null;
        try {
          old.close();
        } catch {
          // ignore
        }
      }

      clearTimers();
      timeoutId = window.setTimeout(() => {
        if (settled || joinedAcked || attemptId !== myAttempt || this.peer !== peer || this.guestActionSeq !== seq) {
          return;
        }
        if (channelRetries < 2) {
          channelRetries++;
          scheduleReconnectAttempt(600, 'Still connecting — retrying relay...');
          return;
        }
        failJoin(
          `Could not connect to lobby "${cleanCode}". Ask the host to keep the lobby tab open and double-check the code.`,
          'ROOM_NOT_FOUND'
        );
      }, 10_000);

      const conn = peer.connect(peerIdForRoom(cleanCode, targetEpoch), {
        reliable: true,
        serialization: 'json',
      });
      if (!conn) {
        pendingConnectWhenOpen = true;
        return;
      }
      this.guestConn = conn;

      conn.on('open', () => {
        if (this.guestConn !== conn || attemptId !== myAttempt) return;
        conn.send({
          type: 'room:join',
          roomCode: cleanCode,
          playerName: this.myName,
          passcode: sanitizeText(opts.passcode, 16),
          playerId: opts.playerId,
          playerToken: opts.playerToken,
        });
      });

      conn.on('data', (raw) => {
        if (this.guestConn !== conn) return;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
        const msg = raw as Record<string, unknown>;
        if (msg.type === 'pong') return;

        if (msg.type === 'host:handoff') {
          this.attemptFailoverMigration(
            msg.newHostId as string,
            Number(msg.epoch),
            msg.tokens as Array<[string, string]> | undefined
          );
          return;
        }

        if (msg.type === 'room:joined') {
          settled = true;
          joinedAcked = true;
          this.sameHostReconnectAttempts = 0;
          clearTimers();
          startGuestPing(conn);
          this.isHostMode = false;
          this.myPlayerId = msg.playerId as string;
          this.myToken = msg.playerToken as string;
          this.lastGuestState = msg.state as GameSnapshot;
          this.lastGuestChat = (msg.chat as ChatMessage[]) ?? [];
          this.guestEpoch = this.lastGuestState.migrationEpoch ?? targetEpoch;
          this.emit({ type: 'status', status: 'connected' });
          this.emit({
            type: 'room:joined',
            state: this.lastGuestState,
            playerId: this.myPlayerId,
            playerToken: this.myToken,
            chat: this.lastGuestChat,
            isHost: false,
          });
          return;
        }
        if (msg.type === 'room:state') {
          this.lastGuestState = msg.state as GameSnapshot;
          this.emit({ type: 'room:state', state: this.lastGuestState });
          return;
        }
        if (msg.type === 'chat:message') {
          const cm = msg.message as ChatMessage;
          if (!this.lastGuestChat.some((x) => x.id === cm.id)) {
            this.lastGuestChat = [...this.lastGuestChat.slice(-59), cm];
          }
          this.emit({ type: 'chat:message', message: cm });
          return;
        }
        if (msg.type === 'room:left') {
          this.intentionalLeave = true;
          this.teardown();
          this.emit({ type: 'room:left' });
          return;
        }
        if (msg.type === 'room:kicked') {
          this.intentionalLeave = true;
          const message = (msg.message as string) || 'Removed by host.';
          this.teardown();
          this.emit({ type: 'room:kicked', message });
          return;
        }
        if (msg.type === 'error') {
          const code = msg.code as string | undefined;
          const isJoinReject =
            !joinedAcked &&
            (code === 'PASSCODE_REQUIRED' ||
              code === 'WRONG_PASSCODE' ||
              code === 'ROOM_FULL' ||
              code === 'GAME_STARTED');
          if (isJoinReject) {
            settled = true;
            clearTimers();
            this.teardown();
            this.emit({ type: 'status', status: 'idle' });
          }
          this.emit({
            type: 'error',
            message: (msg.message as string) || 'Connection error.',
            code,
            roomCode: (msg.roomCode as string | undefined) ?? cleanCode,
          });
        }
      });

      conn.on('error', () => {
        if (this.guestConn !== conn || attemptId !== myAttempt || joinedAcked || settled) return;
        if (channelRetries < 2) {
          channelRetries++;
          scheduleReconnectAttempt(1100, 'Connection blocked — retrying via relay...');
          return;
        }
        failJoin(
          `Connection blocked while reaching "${cleanCode}". Try switching Wi-Fi/mobile data or ask the host to re-open the lobby.`,
          'ROOM_NOT_FOUND'
        );
      });

      conn.on('close', () => {
        if (this.guestConn !== conn || this.guestActionSeq !== seq) return;
        if (joinedAcked) {
          handleUnexpectedDisconnect();
          return;
        }
        if (attemptId !== myAttempt || settled) return;
        if (channelRetries < 2) {
          channelRetries++;
          scheduleReconnectAttempt(1200, 'Connection dropped — retrying...');
          return;
        }
        failJoin(
          `Connection to lobby "${cleanCode}" closed before joining. Ask the host to keep the lobby tab open.`,
          'ROOM_NOT_FOUND'
        );
      });
    };

    peer.on('open', () => {
      if (this.peer !== peer || this.guestActionSeq !== seq) return;
      // Never tear down an already-open P2P DataChannel just because signaling reconnected!
      if (joinedAcked) return;
      if (!this.guestConn || pendingConnectWhenOpen) {
        connectToHost();
      }
    });

    peer.on('error', (err) => {
      if (this.peer !== peer || this.guestActionSeq !== seq) return;
      // Once the P2P DataChannel is open, signaling errors do NOT break the match
      if (joinedAcked) return;

      if (err.type === 'peer-unavailable') {
        if (unavailableRetries < 3) {
          unavailableRetries++;
          clearTimers();
          scheduleReconnectAttempt(1300 + unavailableRetries * 450, 'Finding host lobby — retrying...');
          return;
        }
        failJoin(
          `Lobby "${cleanCode}" wasn't found. Check the code and ask the host to keep their tab open.`,
          'ROOM_NOT_FOUND'
        );
        return;
      }

      if (
        err.type === 'network' ||
        err.type === 'socket-error' ||
        err.type === 'socket-closed' ||
        err.type === 'server-error' ||
        err.type === 'disconnected' ||
        err.type === 'webrtc'
      ) {
        if (signalingRetries < 3) {
          signalingRetries++;
          clearTimers();
          if (err.type === 'webrtc') {
            scheduleReconnectAttempt(1200, 'Retrying peer connection...');
          } else {
            pendingConnectWhenOpen = true;
            retryTimerId = window.setTimeout(() => {
              retryTimerId = null;
              if (settled || joinedAcked || this.peer !== peer || this.guestActionSeq !== seq) return;
              if (peer.disconnected && !peer.destroyed) {
                try {
                  peer.reconnect();
                  return;
                } catch {
                  // fall through to retry connect
                }
              }
              connectToHost();
            }, 1000 * signalingRetries);
          }
          return;
        }
      }

      failJoin(
        'Could not connect to peer-to-peer signaling. Check your network and try again in a moment.'
      );
    });
  }

  public sendAction(type: string, extra: Record<string, unknown> = {}) {
    const payload: Record<string, unknown> = {
      type,
      playerId: this.myPlayerId,
      playerToken: this.myToken,
      ...extra,
    };

    if (this.isHostMode && this.hostRoom) {
      void this.handleIncomingOnHost(null, payload);
      return;
    }

    if (this.guestConn && this.guestConn.open) {
      this.guestConn.send(payload);
    } else {
      this.emit({ type: 'error', message: 'Not connected to the lobby.' });
    }
  }

  public leaveRoom() {
    this.intentionalLeave = true;
    if (this.isHostMode && this.hostRoom) {
      const room = this.hostRoom;
      const survivingGuests = room.state.players
        .filter((p) => !p.isBot && p.id !== room.hostPlayerId && room.conns.has(p.id))
        .sort((a, b) => a.seatIndex - b.seatIndex);

      if ((room.state.phase === 'playing' || room.state.phase === 'finished') && survivingGuests.length > 0) {
        // Graceful instant host handoff!
        const nextHost = survivingGuests[0];
        const nextEpoch = (room.state.migrationEpoch ?? 0) + 1;
        const handedTokens = Array.from(room.tokens.entries());
        for (const g of survivingGuests) {
          const c = room.conns.get(g.id);
          if (c) {
            this.sendConn(c, {
              type: 'host:handoff',
              newHostId: nextHost.id,
              epoch: nextEpoch,
              tokens: g.id === nextHost.id ? handedTokens : undefined,
            });
          }
        }
        window.setTimeout(() => this.teardown(), 120);
        this.emit({ type: 'room:left' });
        return;
      }

      for (const conn of room.conns.values()) {
        this.sendConn(conn, { type: 'room:kicked', message: 'The host closed the lobby.' });
      }
      window.setTimeout(() => this.teardown(), 60);
      this.emit({ type: 'room:left' });
      return;
    }

    if (this.guestConn && this.guestConn.open) {
      this.guestConn.send({
        type: 'room:leave',
        playerId: this.myPlayerId,
        playerToken: this.myToken,
      });
    }
    this.teardown();
    this.emit({ type: 'room:left' });
  }
}

export const p2pClient = new BarrierP2PClient();
