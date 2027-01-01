import Peer, { DataConnection } from 'peerjs';
import {
  applyGameAction,
  ChatMessage,
  chooseBotAction,
  createPlayerStateFromSeat,
  GameAction,
  GameMode,
  GameSnapshot,
  getBoardSize,
  getLegalMoves,
  getSeatConfigs,
  MODE_INFO,
  PlayerState,
  TurnTimerOption,
  WallOrientation,
} from '../../shared/gameEngine';

const PEER_PREFIX = 'neverfear-barrier-';
const BOT_NAMES = ['Vex', 'Kira', 'Nova', 'Zed', 'Astra', 'Rune'];
const MAX_CHAT_HISTORY = 60;

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export type P2PEvent =
  | { type: 'status'; status: 'idle' | 'connecting' | 'connected' | 'error' }
  | { type: 'room:joined'; state: GameSnapshot; playerId: string; playerToken: string; chat: ChatMessage[]; isHost: boolean }
  | { type: 'room:state'; state: GameSnapshot }
  | { type: 'room:left' }
  | { type: 'room:kicked'; message: string }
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

function peerIdForRoom(code: string): string {
  return `${PEER_PREFIX}${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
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
}

export class BarrierP2PClient {
  private peer: Peer | null = null;
  private hostRoom: HostRoomState | null = null;
  private guestConn: DataConnection | null = null;
  private myPlayerId = '';
  private myToken = '';
  private isHostMode = false;
  private handlers = new Set<EventHandler>();
  public status: 'idle' | 'connecting' | 'connected' | 'error' = 'idle';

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

  private teardown() {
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
    this.myPlayerId = '';
    this.myToken = '';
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
      conn.send(payload);
    }
  }

  private broadcastRoom(room: HostRoomState, payload: Record<string, unknown>) {
    // Deliver locally to host
    if (payload.type === 'room:state') {
      this.emit({ type: 'room:state', state: payload.state as GameSnapshot });
    } else if (payload.type === 'chat:message') {
      this.emit({ type: 'chat:message', message: payload.message as ChatMessage });
    }
    // Deliver to all connected WebRTC guests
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
      })
    );

    room.state = {
      ...room.state,
      mode,
      boardSize: getBoardSize(mode),
      players: nextPlayers,
      walls: [],
      activeSeat: 0,
      turnNumber: 1,
      winnerSeat: null,
      winnerTeam: null,
      winReason: null,
      turnDeadline: null,
      lastAction: null,
      phase: 'lobby',
    };
  }

  private resetMatchState(room: HostRoomState) {
    this.clearHostTimers(room);
    const configs = getSeatConfigs(room.state.mode);
    const nextPlayers = room.state.players
      .map((p) => {
        const seat = configs.find((c) => c.seatIndex === p.seatIndex) ?? configs[0];
        return createPlayerStateFromSeat(seat, {
          id: p.id,
          name: p.name,
          isBot: p.isBot,
          isHost: p.id === room.hostPlayerId,
          connected: p.isBot ? true : p.id === room.hostPlayerId || room.conns.has(p.id),
          mode: room.state.mode,
        });
      })
      .sort((a, b) => a.seatIndex - b.seatIndex);

    const now = Date.now();
    room.state = {
      ...room.state,
      boardSize: getBoardSize(room.state.mode),
      players: nextPlayers,
      walls: [],
      activeSeat: nextPlayers[0]?.seatIndex ?? 0,
      turnNumber: 1,
      winnerSeat: null,
      winnerTeam: null,
      winReason: null,
      phase: 'playing',
      turnDeadline: room.state.turnTimerSec > 0 ? now + room.state.turnTimerSec * 1000 : null,
      lastAction: null,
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
                ? `Team ${room.state.winnerTeam === 'ember' ? 'Ember' : 'Tide'} wins the match!`
                : `${w?.name ?? 'Player'} reached their side first!`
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
    if (!expected || !timingSafeEqualStr(playerToken, expected)) return null;
    return room.state.players.find((p) => p.id === playerId) ?? null;
  }

  private removeGuestFromRoom(room: HostRoomState, playerId: string, voluntary: boolean) {
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) return;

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
      // Check seamless reconnect with existing token
      if (typeof msg.playerId === 'string' && typeof msg.playerToken === 'string') {
        const existing = this.getAuthenticatedPlayer(room, msg.playerId, msg.playerToken);
        if (existing) {
          existing.connected = true;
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
        replyError('This lobby is already full.', 'ROOM_FULL');
        return;
      }

      const playerName = sanitizeText(msg.playerName, 20) || `Player ${room.state.players.length + 1}`;
      const seatCfg = getSeatConfigs(room.state.mode).find((s) => s.seatIndex === openSeat)!;
      const playerId = makeUuid();
      const playerToken = randomBytesHex(20);

      const newPlayer = createPlayerStateFromSeat(seatCfg, {
        id: playerId,
        name: playerName,
        isBot: false,
        isHost: false,
        connected: true,
        mode: room.state.mode,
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

    // Authenticated actions
    const actor = this.getAuthenticatedPlayer(room, msg.playerId, msg.playerToken);
    if (!actor) {
      replyError('Session expired. Please rejoin the lobby.');
      return;
    }

    if (type === 'room:leave') {
      if (actor.id === room.hostPlayerId) {
        this.teardown();
        this.emit({ type: 'room:left' });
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
      });
      room.state = {
        ...room.state,
        players: [...room.state.players, bot].sort((a, b) => a.seatIndex - b.seatIndex),
      };
      this.pushSystemMessage(room, `${botName} added to the match.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
      return;
    }

    if (type === 'lobby:remove_player') {
      if (!actor.isHost || room.state.phase !== 'lobby') return;
      const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
      const target = room.state.players.find((p) => p.id === targetId);
      if (!target || target.id === actor.id) return;
      if (!target.isBot) {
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
      this.resetMatchState(room);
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
            ? `Team ${room.state.winnerTeam === 'ember' ? 'Ember' : 'Tide'} wins the match!`
            : `${w?.name ?? actor.name} wins!`
        );
      } else {
        this.scheduleHostHooks(room);
      }
      return;
    }

    if (type === 'game:restart') {
      if (!actor.isHost) {
        replyError('Only the host can start a rematch.');
        return;
      }
      this.resetMatchState(room);
      this.pushSystemMessage(room, 'Rematch started!');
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
      const opponents = room.state.players.filter((p) =>
        room.state.mode === 'teams' ? p.team !== actor.team : p.seatIndex !== actor.seatIndex
      );
      const winner = opponents[0] ?? room.state.players[0];
      room.state = {
        ...room.state,
        phase: 'finished',
        winnerSeat: winner.seatIndex,
        winnerTeam: room.state.mode === 'teams' ? winner.team : null,
        winReason: 'resign',
        turnDeadline: null,
        lastAction: { type: 'resign', seatIndex: actor.seatIndex, timestamp: Date.now() },
      };
      this.pushSystemMessage(room, `${actor.name} resigned.`);
      this.broadcastRoom(room, { type: 'room:state', state: room.state });
    }
  }

  public async createRoom(opts: {
    playerName: string;
    roomName: string;
    mode: GameMode;
    passcode: string;
    turnTimerSec: TurnTimerOption;
  }, attempt = 0) {
    this.teardown();
    this.emit({ type: 'status', status: 'connecting' });

    const roomCode = generateRoomCode();
    const hostPeerId = peerIdForRoom(roomCode);
    const playerName = sanitizeText(opts.playerName, 20) || 'Host';
    const roomName = sanitizeText(opts.roomName, 32) || `${playerName}'s ${MODE_INFO[opts.mode].shortLabel} Room`;
    const passcodeRaw = sanitizeText(opts.passcode, 16);
    const hashed = passcodeRaw ? await hashPasscode(passcodeRaw) : null;

    const peer = new Peer(hostPeerId, {
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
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
      });

      const room: HostRoomState = {
        state: {
          roomCode,
          roomName,
          hasPasscode: Boolean(hashed),
          mode: opts.mode,
          boardSize: getBoardSize(opts.mode),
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
      };

      this.hostRoom = room;
      this.isHostMode = true;
      this.myPlayerId = hostPlayerId;
      this.myToken = hostToken;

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
      conn.on('data', (raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
        void this.handleIncomingOnHost(conn, raw as Record<string, unknown>);
      });
      conn.on('close', () => {
        if (!this.hostRoom) return;
        const pid = this.hostRoom.connToPlayer.get(conn);
        if (pid) {
          this.removeGuestFromRoom(this.hostRoom, pid, false);
        }
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'unavailable-id' && attempt < 4) {
        this.teardown();
        void this.createRoom(opts, attempt + 1);
        return;
      }
      this.emit({ type: 'status', status: 'error' });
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
  }) {
    const cleanCode = sanitizeText(opts.roomCode, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) {
      this.emit({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'Enter a valid room code.' });
      return;
    }

    this.teardown();
    this.emit({ type: 'status', status: 'connecting' });

    const peer = new Peer({
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (!settled && this.peer === peer) {
        settled = true;
        this.teardown();
        this.emit({ type: 'status', status: 'error' });
        this.emit({
          type: 'error',
          code: 'ROOM_NOT_FOUND',
          message: `Could not reach lobby "${cleanCode}". Make sure the host still has the lobby open.`,
        });
      }
    }, 10_000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(peerIdForRoom(cleanCode), { reliable: true });
      this.guestConn = conn;

      conn.on('open', () => {
        if (this.guestConn !== conn) return;
        settled = true;
        window.clearTimeout(timeoutId);
        conn.send({
          type: 'room:join',
          roomCode: cleanCode,
          playerName: sanitizeText(opts.playerName, 20) || 'Player',
          passcode: sanitizeText(opts.passcode, 16),
          playerId: opts.playerId,
          playerToken: opts.playerToken,
        });
      });

      conn.on('data', (raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
        const msg = raw as Record<string, unknown>;
        if (msg.type === 'room:joined') {
          this.isHostMode = false;
          this.myPlayerId = msg.playerId as string;
          this.myToken = msg.playerToken as string;
          this.emit({ type: 'status', status: 'connected' });
          this.emit({
            type: 'room:joined',
            state: msg.state as GameSnapshot,
            playerId: this.myPlayerId,
            playerToken: this.myToken,
            chat: (msg.chat as ChatMessage[]) ?? [],
            isHost: false,
          });
          return;
        }
        if (msg.type === 'room:state') {
          this.emit({ type: 'room:state', state: msg.state as GameSnapshot });
          return;
        }
        if (msg.type === 'chat:message') {
          this.emit({ type: 'chat:message', message: msg.message as ChatMessage });
          return;
        }
        if (msg.type === 'room:left') {
          this.teardown();
          this.emit({ type: 'room:left' });
          return;
        }
        if (msg.type === 'room:kicked') {
          const message = (msg.message as string) || 'Removed by host.';
          this.teardown();
          this.emit({ type: 'room:kicked', message });
          return;
        }
        if (msg.type === 'error') {
          this.emit({
            type: 'error',
            message: (msg.message as string) || 'Connection error.',
            code: msg.code as string | undefined,
            roomCode: (msg.roomCode as string | undefined) ?? cleanCode,
          });
        }
      });

      conn.on('close', () => {
        if (this.guestConn === conn && this.myPlayerId) {
          this.teardown();
          this.emit({
            type: 'room:kicked',
            message: 'Disconnected from the host lobby.',
          });
        }
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      settled = true;
      window.clearTimeout(timeoutId);
      const notFound = err.type === 'peer-unavailable';
      this.teardown();
      this.emit({ type: 'status', status: 'error' });
      this.emit({
        type: 'error',
        code: notFound ? 'ROOM_NOT_FOUND' : undefined,
        message: notFound
          ? `Lobby "${cleanCode}" wasn't found. Check the code and ask the host to keep their tab open.`
          : 'Could not connect to peer-to-peer signaling. Try again in a moment.',
      });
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
    if (this.isHostMode) {
      // Notify connected guests politely before destroying peer
      if (this.hostRoom) {
        for (const conn of this.hostRoom.conns.values()) {
          this.sendConn(conn, { type: 'room:kicked', message: 'The host closed the lobby.' });
        }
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
