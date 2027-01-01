import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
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
  LastAction,
  MODE_INFO,
  PlayerState,
  recordRoundResignWin,
  SeriesTarget,
  TeamId,
  TurnTimerOption,
  Wall,
  WallOrientation,
} from '../../shared/gameEngine';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';

const BOT_NAMES = ['Vex', 'Kira', 'Nova', 'Zed', 'Astra', 'Rune'];
const MAX_CHAT_HISTORY = 60;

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

interface FirestoreRoomDoc {
  roomCode: string;
  roomName: string;
  hostUid: string;
  hasPasscode: boolean;
  passcodeHash: string | null;
  passcodeSalt: string | null;
  memberUids: string[];
  mode: GameMode;
  boardSize: number;
  wallsEach: number;
  phase: 'lobby' | 'playing' | 'finished';
  turnTimerSec: TurnTimerOption;
  turnDeadline: number | null;
  players: PlayerState[];
  walls: Wall[];
  activeSeat: number;
  turnNumber: number;
  winnerSeat: number | null;
  winnerTeam: TeamId | null;
  winReason: 'goal' | 'resign' | 'forfeit' | null;
  seriesTarget: SeriesTarget;
  roundNumber: number;
  seriesWins: Record<string, number>;
  seriesComplete: boolean;
  migrationEpoch: number;
  lastAction: LastAction | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

class RoomRuleError extends Error {
  public code: string;
  public roomCode?: string;
  constructor(message: string, code: string, roomCode?: string) {
    super(message);
    this.code = code;
    this.roomCode = roomCode;
  }
}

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

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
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

function docToSnapshot(data: FirestoreRoomDoc): GameSnapshot {
  const players = (data.players ?? [])
    .map((p) => ({
      ...p,
      isHost: p.id === data.hostUid,
      connected: true,
    }))
    .sort((a, b) => a.seatIndex - b.seatIndex);

  return {
    roomCode: data.roomCode,
    roomName: data.roomName,
    hasPasscode: Boolean(data.hasPasscode),
    mode: data.mode,
    boardSize: data.boardSize ?? getBoardSize(data.mode),
    wallsEach: clampWallsEach(data.wallsEach, data.mode),
    phase: data.phase,
    turnTimerSec: data.turnTimerSec ?? 0,
    turnDeadline: data.turnDeadline ?? null,
    players,
    walls: data.walls ?? [],
    activeSeat: data.activeSeat ?? 0,
    turnNumber: data.turnNumber ?? 1,
    winnerSeat: data.winnerSeat ?? null,
    winnerTeam: data.winnerTeam ?? null,
    winReason: data.winReason ?? null,
    seriesTarget: data.seriesTarget ?? 1,
    roundNumber: data.roundNumber ?? 1,
    seriesWins: data.seriesWins ?? {},
    seriesComplete: Boolean(data.seriesComplete),
    migrationEpoch: data.migrationEpoch ?? 0,
    lastAction: data.lastAction ?? null,
  };
}

function snapshotToMutableFields(state: GameSnapshot, hostUid: string, memberUids: string[]) {
  const cleanedPlayers = state.players
    .map((p) => ({
      ...p,
      isHost: p.id === hostUid,
      connected: true,
    }))
    .sort((a, b) => a.seatIndex - b.seatIndex);

  return stripUndefined({
    hostUid,
    memberUids,
    mode: state.mode,
    boardSize: state.boardSize ?? getBoardSize(state.mode),
    wallsEach: clampWallsEach(state.wallsEach, state.mode),
    phase: state.phase,
    turnTimerSec: state.turnTimerSec,
    turnDeadline: state.turnDeadline ?? null,
    players: cleanedPlayers,
    walls: state.walls,
    activeSeat: state.activeSeat,
    turnNumber: state.turnNumber,
    winnerSeat: state.winnerSeat ?? null,
    winnerTeam: state.winnerTeam ?? null,
    winReason: state.winReason ?? null,
    seriesTarget: state.seriesTarget ?? 1,
    roundNumber: state.roundNumber ?? 1,
    seriesWins: state.seriesWins ?? {},
    seriesComplete: Boolean(state.seriesComplete),
    migrationEpoch: state.migrationEpoch ?? 0,
    lastAction: state.lastAction ?? null,
  });
}

function authErrorMessage(err: unknown): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in popup was closed. Please sign in with Google to play online.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Google Sign-In is not authorized for ${host} yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while signing in. Check your connection and try again.';
  }
  return 'Could not sign in with Google. Please try again.';
}

export class BarrierP2PClient {
  private roomCode: string | null = null;
  private roomUnsub: Unsubscribe | null = null;
  private chatUnsub: Unsubscribe | null = null;
  private currentDoc: FirestoreRoomDoc | null = null;
  private currentChat: ChatMessage[] = [];
  private seenChatIds = new Set<string>();
  private myPlayerId = '';
  private myName = '';
  private lastChatAt = 0;
  private intentionalLeave = false;
  private botTimer: number | null = null;
  private turnTimer: number | null = null;
  private botCounter = 0;
  private authReadyPromise: Promise<User | null> | null = null;
  private handlers = new Set<EventHandler>();
  public status: 'idle' | 'connecting' | 'connected' | 'error' = 'idle';

  public onEvent(handler: EventHandler): () => void {
    this.handlers.add(handler);
    handler({ type: 'status', status: this.status });
    return () => {
      this.handlers.delete(handler);
    };
  }

  public onAuthChange(cb: (user: User | null) => void): () => void {
    return onAuthStateChanged(auth, cb);
  }

  public async signInWithGoogle(): Promise<User | null> {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      return cred.user;
    } catch (err) {
      this.emit({ type: 'error', message: authErrorMessage(err) });
      return null;
    }
  }

  public async signOut(): Promise<void> {
    if (this.roomCode) {
      this.leaveRoom();
    }
    await signOut(auth);
  }

  private waitForInitialAuth(): Promise<User | null> {
    if (auth.currentUser) return Promise.resolve(auth.currentUser);
    if (!this.authReadyPromise) {
      this.authReadyPromise = new Promise((resolve) => {
        const unsub = onAuthStateChanged(auth, (u) => {
          unsub();
          resolve(u);
        });
      });
    }
    return this.authReadyPromise;
  }

  private async ensureSignedIn(): Promise<User | null> {
    const existing = await this.waitForInitialAuth();
    if (existing) {
      if (!existing.emailVerified) {
        this.emit({
          type: 'error',
          message: 'Please sign in with a verified Google account to play online.',
        });
        return null;
      }
      return existing;
    }
    return this.signInWithGoogle();
  }

  private emit(ev: P2PEvent) {
    if (ev.type === 'status') this.status = ev.status;
    for (const h of this.handlers) {
      h(ev);
    }
  }

  private clearTimers() {
    if (this.botTimer !== null) {
      window.clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.turnTimer !== null) {
      window.clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
  }

  private teardown() {
    this.clearTimers();
    if (this.roomUnsub) {
      this.roomUnsub();
      this.roomUnsub = null;
    }
    if (this.chatUnsub) {
      this.chatUnsub();
      this.chatUnsub = null;
    }
    this.roomCode = null;
    this.currentDoc = null;
    this.currentChat = [];
    this.seenChatIds.clear();
    this.myPlayerId = '';
  }

  private findFirstOpenSeatIndex(state: GameSnapshot): number | null {
    const configs = getSeatConfigs(state.mode);
    const taken = new Set(state.players.map((p) => p.seatIndex));
    for (const cfg of configs) {
      if (!taken.has(cfg.seatIndex)) return cfg.seatIndex;
    }
    return null;
  }

  private rebuildSeatsForMode(data: FirestoreRoomDoc, mode: GameMode): GameSnapshot {
    const configs = getSeatConfigs(mode);
    const defaultWalls = MODE_INFO[mode].wallsEach;
    const humans = [...data.players].filter((p) => !p.isBot).sort((a, b) => a.seatIndex - b.seatIndex);
    const bots = [...data.players].filter((p) => p.isBot).sort((a, b) => a.seatIndex - b.seatIndex);
    const kept = [...humans, ...bots].slice(0, configs.length);

    const nextPlayers: PlayerState[] = kept.map((p, idx) =>
      createPlayerStateFromSeat(configs[idx], {
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        isHost: p.id === data.hostUid,
        connected: true,
        mode,
        wallsEach: defaultWalls,
      })
    );

    return {
      ...docToSnapshot(data),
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

  private async postChat(roomCode: string, text: string, isSystem: boolean, senderName?: string, color?: string) {
    const user = auth.currentUser;
    if (!user) return;
    const clean = sanitizeText(text, 220);
    if (!clean) return;
    const msgId = makeUuid();
    const path = `rooms/${roomCode}/messages/${msgId}`;
    try {
      await setDoc(doc(db, 'rooms', roomCode, 'messages', msgId), {
        authorUid: user.uid,
        senderId: isSystem ? 'system' : user.uid,
        senderName: sanitizeText(senderName ?? (isSystem ? 'System' : this.myName || 'Player'), 32) || 'Player',
        color: color && color.length >= 4 && color.length <= 16 ? color : '#94A3B8',
        text: clean,
        isSystem,
        timestamp: Date.now(),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  private subscribeToRoom(roomCode: string) {
    if (this.roomUnsub) this.roomUnsub();
    if (this.chatUnsub) this.chatUnsub();

    const roomPath = `rooms/${roomCode}`;
    const roomRef = doc(db, 'rooms', roomCode);

    this.roomUnsub = onSnapshot(
      roomRef,
      (snap) => {
        if (this.roomCode !== roomCode) return;
        if (!snap.exists()) {
          if (!this.intentionalLeave) {
            this.teardown();
            this.emit({ type: 'room:kicked', message: 'The host closed the lobby.' });
          }
          return;
        }
        const data = snap.data() as FirestoreRoomDoc;
        if (!this.intentionalLeave && this.myPlayerId && !(data.memberUids ?? []).includes(this.myPlayerId)) {
          this.teardown();
          this.emit({ type: 'room:kicked', message: 'You were removed from the lobby by the host.' });
          return;
        }
        this.currentDoc = data;
        const snapshot = docToSnapshot(data);
        this.emit({ type: 'room:state', state: snapshot });
        this.scheduleHostHooks(data, snapshot);
      },
      (error) => {
        if (this.intentionalLeave || this.roomCode !== roomCode) return;
        const msg = error instanceof Error ? error.message : String(error);
        if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
          this.teardown();
          this.emit({ type: 'room:kicked', message: 'Access to this lobby ended.' });
          return;
        }
        try {
          handleFirestoreError(error, OperationType.GET, roomPath);
        } catch {
          this.emit({ type: 'error', message: 'Lost connection to live lobby updates. Retrying...' });
        }
      }
    );

    const chatPath = `rooms/${roomCode}/messages`;
    const chatQuery = query(
      collection(db, 'rooms', roomCode, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(MAX_CHAT_HISTORY)
    );

    this.chatUnsub = onSnapshot(
      chatQuery,
      (snap) => {
        if (this.roomCode !== roomCode) return;
        for (const change of snap.docChanges()) {
          if (change.type !== 'added') continue;
          const id = change.doc.id;
          if (this.seenChatIds.has(id)) continue;
          this.seenChatIds.add(id);
          const d = change.doc.data() as {
            senderId: string;
            senderName: string;
            color: string;
            text: string;
            timestamp: number;
            isSystem?: boolean;
          };
          const cm: ChatMessage = {
            id,
            senderId: d.senderId,
            senderName: d.senderName,
            color: d.color,
            text: d.text,
            timestamp: d.timestamp || Date.now(),
            isSystem: Boolean(d.isSystem),
          };
          this.currentChat = [...this.currentChat.slice(-(MAX_CHAT_HISTORY - 1)), cm];
          this.emit({ type: 'chat:message', message: cm });
        }
      },
      (error) => {
        if (this.intentionalLeave || this.roomCode !== roomCode) return;
        console.warn('Chat listener warning:', chatPath, error);
      }
    );
  }

  private scheduleHostHooks(data: FirestoreRoomDoc, snapshot: GameSnapshot) {
    this.clearTimers();
    if (snapshot.phase !== 'playing') return;
    const myUid = auth.currentUser?.uid;
    if (!myUid) return;

    const isHost = data.hostUid === myUid;
    const active = snapshot.players.find((p) => p.seatIndex === snapshot.activeSeat);
    if (!active) return;

    const targetCode = snapshot.roomCode;
    const expectedTurn = snapshot.turnNumber;
    const expectedSeat = snapshot.activeSeat;

    if (active.isBot) {
      // Host moves bots promptly; a fallback seated member moves them only if host closed their tab
      const delay = isHost ? 650 : 2800;
      this.botTimer = window.setTimeout(() => {
        this.botTimer = null;
        if (this.roomCode !== targetCode) return;
        void this.executeBotTurn(targetCode, expectedTurn, expectedSeat);
      }, delay);
      return;
    }

    if (snapshot.turnTimerSec > 0 && snapshot.turnDeadline) {
      const baseDelay = Math.max(300, snapshot.turnDeadline - Date.now());
      const delay = isHost ? baseDelay : baseDelay + 2200;
      this.turnTimer = window.setTimeout(() => {
        this.turnTimer = null;
        if (this.roomCode !== targetCode) return;
        void this.executeTurnTimeout(targetCode, expectedTurn, expectedSeat);
      }, delay);
    }
  }

  private async executeBotTurn(roomCode: string, expectedTurn: number, expectedSeat: number) {
    const roomRef = doc(db, 'rooms', roomCode);
    let winNotice: string | null = null;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const data = snap.data() as FirestoreRoomDoc;
        if (data.phase !== 'playing' || data.turnNumber !== expectedTurn || data.activeSeat !== expectedSeat) return;
        const state = docToSnapshot(data);
        const curr = state.players.find((p) => p.seatIndex === state.activeSeat);
        if (!curr || !curr.isBot) return;

        const action = chooseBotAction(state, curr.seatIndex);
        const res = applyGameAction(state, curr.seatIndex, action);
        if (!res.ok) return;

        tx.update(roomRef, {
          ...snapshotToMutableFields(res.state, data.hostUid, data.memberUids),
          updatedAt: serverTimestamp(),
        });

        if (res.state.phase === 'finished') {
          const w = res.state.players.find((p) => p.seatIndex === res.state.winnerSeat);
          winNotice = res.state.winnerTeam
            ? `Team ${res.state.winnerTeam === 'ember' ? 'Ember' : 'Tide'} wins round ${res.state.roundNumber ?? 1}!`
            : `${w?.name ?? 'Player'} wins round ${res.state.roundNumber ?? 1}!`;
        }
      });
      if (winNotice) void this.postChat(roomCode, winNotice, true);
    } catch {
      // Ignore harmless transaction contention when two clients check the same bot turn
    }
  }

  private async executeTurnTimeout(roomCode: string, expectedTurn: number, expectedSeat: number) {
    const roomRef = doc(db, 'rooms', roomCode);
    let notice: string | null = null;
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const data = snap.data() as FirestoreRoomDoc;
        if (data.phase !== 'playing' || data.turnNumber !== expectedTurn || data.activeSeat !== expectedSeat) return;
        if (!data.turnDeadline || Date.now() < data.turnDeadline - 200) return;

        const state = docToSnapshot(data);
        const curr = state.players.find((p) => p.seatIndex === state.activeSeat);
        if (!curr) return;

        const legal = getLegalMoves(
          curr.seatIndex,
          state.players,
          state.walls,
          state.boardSize ?? getBoardSize(state.mode)
        );
        if (legal.length === 0) return;

        const chosen = legal[Math.floor(Math.random() * legal.length)];
        const res = applyGameAction(state, curr.seatIndex, { type: 'move', to: chosen });
        if (!res.ok) return;

        const nextState: GameSnapshot = {
          ...res.state,
          lastAction: {
            type: 'timeout',
            seatIndex: curr.seatIndex,
            from: curr.pos,
            to: chosen,
            timestamp: Date.now(),
          },
        };
        tx.update(roomRef, {
          ...snapshotToMutableFields(nextState, data.hostUid, data.memberUids),
          updatedAt: serverTimestamp(),
        });
        notice = `${curr.name} ran out of time and moved automatically.`;
      });
      if (notice) void this.postChat(roomCode, notice, true);
    } catch {
      // Ignore harmless contention
    }
  }

  public async createRoom(opts: {
    playerName: string;
    roomName: string;
    mode: GameMode;
    passcode: string;
    turnTimerSec: TurnTimerOption;
    seriesTarget?: SeriesTarget;
    wallsEach?: number;
  }) {
    this.intentionalLeave = false;
    this.emit({ type: 'status', status: 'connecting' });

    const user = await this.ensureSignedIn();
    if (!user) {
      this.emit({ type: 'status', status: 'idle' });
      return;
    }

    this.teardown();
    const playerName = sanitizeText(opts.playerName || user.displayName || 'Host', 20) || 'Host';
    const roomName = sanitizeText(opts.roomName, 32) || `${playerName}'s ${MODE_INFO[opts.mode].shortLabel} Room`;
    const passcodeRaw = sanitizeText(opts.passcode, 16);
    const hashed = passcodeRaw ? await hashPasscode(passcodeRaw) : null;
    const seriesTarget: SeriesTarget = opts.seriesTarget ?? 1;
    const wallsEach = opts.wallsEach !== undefined ? clampWallsEach(opts.wallsEach, opts.mode) : MODE_INFO[opts.mode].wallsEach;

    for (let attempt = 0; attempt < 5; attempt++) {
      const roomCode = generateRoomCode();
      const roomRef = doc(db, 'rooms', roomCode);
      const seat = getSeatConfigs(opts.mode)[0];
      const hostPlayer = createPlayerStateFromSeat(seat, {
        id: user.uid,
        name: playerName,
        isBot: false,
        isHost: true,
        connected: true,
        mode: opts.mode,
        wallsEach,
      });

      const docData: FirestoreRoomDoc = stripUndefined({
        roomCode,
        roomName,
        hostUid: user.uid,
        hasPasscode: Boolean(hashed),
        passcodeHash: hashed?.hash ?? null,
        passcodeSalt: hashed?.salt ?? null,
        memberUids: [user.uid],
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      try {
        const created = await runTransaction(db, async (tx) => {
          const existing = await tx.get(roomRef);
          if (existing.exists()) return false;
          tx.set(roomRef, docData);
          return true;
        });
        if (!created) continue;

        this.roomCode = roomCode;
        this.myPlayerId = user.uid;
        this.myName = playerName;
        this.currentDoc = docData;

        const snapshot = docToSnapshot(docData);
        this.subscribeToRoom(roomCode);
        this.emit({ type: 'status', status: 'connected' });
        this.emit({
          type: 'room:joined',
          state: snapshot,
          playerId: user.uid,
          playerToken: user.uid,
          chat: [],
          isHost: true,
        });
        void this.postChat(roomCode, `${playerName} created the lobby. Share code ${roomCode} with friends!`, true);
        return;
      } catch (error) {
        this.emit({ type: 'status', status: 'idle' });
        try {
          handleFirestoreError(error, OperationType.CREATE, `rooms/${roomCode}`);
        } catch {
          this.emit({
            type: 'error',
            message: 'Could not create the lobby. Check your connection and try again.',
          });
        }
        return;
      }
    }

    this.emit({ type: 'status', status: 'idle' });
    this.emit({ type: 'error', message: 'Could not allocate a unique room code. Please try again.' });
  }

  public async joinRoom(opts: {
    roomCode: string;
    playerName: string;
    passcode: string;
    playerId?: string;
    playerToken?: string;
    epoch?: number;
  }) {
    const cleanCode = sanitizeText(opts.roomCode, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode || cleanCode.length < 4) {
      this.emit({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'Enter a valid room code.' });
      return;
    }

    this.intentionalLeave = false;
    this.emit({ type: 'status', status: 'connecting' });

    const user = await this.ensureSignedIn();
    if (!user) {
      this.emit({ type: 'status', status: 'idle' });
      return;
    }

    this.teardown();
    const playerName = sanitizeText(opts.playerName || user.displayName || 'Player', 20) || 'Player';
    const passcodeRaw = sanitizeText(opts.passcode, 16);
    const roomRef = doc(db, 'rooms', cleanCode);

    try {
      let joinedData: FirestoreRoomDoc | null = null;
      let isNewJoin = false;

      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) {
          throw new RoomRuleError(
            `Lobby "${cleanCode}" wasn't found. Double-check the code with the host.`,
            'ROOM_NOT_FOUND',
            cleanCode
          );
        }

        const data = snap.data() as FirestoreRoomDoc;
        const alreadyIn = (data.memberUids ?? []).includes(user.uid);
        if (alreadyIn) {
          joinedData = data;
          return;
        }

        if (data.phase !== 'lobby') {
          throw new RoomRuleError('This match has already started.', 'GAME_STARTED', cleanCode);
        }

        if (data.hasPasscode && data.passcodeHash && data.passcodeSalt) {
          if (!passcodeRaw) {
            throw new RoomRuleError('Enter the lobby passcode to join.', 'PASSCODE_REQUIRED', cleanCode);
          }
          const check = await hashPasscode(passcodeRaw, data.passcodeSalt);
          if (!timingSafeEqualStr(check.hash, data.passcodeHash)) {
            throw new RoomRuleError('Incorrect passcode. Please try again.', 'WRONG_PASSCODE', cleanCode);
          }
        }

        const state = docToSnapshot(data);
        const openSeat = this.findFirstOpenSeatIndex(state);
        if (openSeat === null || data.memberUids.length >= 4) {
          const max = MODE_INFO[data.mode].maxPlayers;
          throw new RoomRuleError(
            data.mode === '1v1'
              ? `This 1v1 lobby is full (${max}/${max}). Ask the host to switch mode to 1v1v1v1 or 2v2 Teams!`
              : `This lobby is already full (${max}/${max}).`,
            'ROOM_FULL',
            cleanCode
          );
        }

        const seatCfg = getSeatConfigs(data.mode).find((s) => s.seatIndex === openSeat)!;
        const newPlayer = createPlayerStateFromSeat(seatCfg, {
          id: user.uid,
          name: playerName,
          isBot: false,
          isHost: false,
          connected: true,
          mode: data.mode,
          wallsEach: clampWallsEach(data.wallsEach, data.mode),
        });

        const nextPlayers = stripUndefined([...data.players, newPlayer].sort((a, b) => a.seatIndex - b.seatIndex));
        const nextMembers = [...data.memberUids, user.uid];

        tx.update(roomRef, {
          memberUids: nextMembers,
          players: nextPlayers,
          updatedAt: serverTimestamp(),
        });

        joinedData = { ...data, memberUids: nextMembers, players: nextPlayers };
        isNewJoin = true;
      });

      if (!joinedData) return;
      const finalData = joinedData as FirestoreRoomDoc;

      this.roomCode = cleanCode;
      this.myPlayerId = user.uid;
      this.myName = playerName;
      this.currentDoc = finalData;

      const snapshot = docToSnapshot(finalData);
      this.subscribeToRoom(cleanCode);
      this.emit({ type: 'status', status: 'connected' });
      this.emit({
        type: 'room:joined',
        state: snapshot,
        playerId: user.uid,
        playerToken: user.uid,
        chat: [],
        isHost: finalData.hostUid === user.uid,
      });

      if (isNewJoin) {
        void this.postChat(cleanCode, `${playerName} joined the lobby.`, true);
      }
    } catch (err) {
      this.emit({ type: 'status', status: 'idle' });
      if (err instanceof RoomRuleError) {
        this.emit({ type: 'error', message: err.message, code: err.code, roomCode: err.roomCode });
        return;
      }
      try {
        handleFirestoreError(err, OperationType.UPDATE, `rooms/${cleanCode}`);
      } catch {
        this.emit({
          type: 'error',
          message: `Could not join lobby "${cleanCode}". Check your connection and try again.`,
          code: 'ROOM_NOT_FOUND',
          roomCode: cleanCode,
        });
      }
    }
  }

  public sendAction(type: string, extra: Record<string, unknown> = {}) {
    if (!this.roomCode || !auth.currentUser) {
      this.emit({ type: 'error', message: 'Not connected to the lobby.' });
      return;
    }
    void this.runRoomAction(this.roomCode, type, extra);
  }

  private async runRoomAction(roomCode: string, type: string, extra: Record<string, unknown>) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;

    if (type === 'chat:send') {
      const now = Date.now();
      if (now - this.lastChatAt < 300) return;
      this.lastChatAt = now;
      const text = sanitizeText(extra.text, 220);
      if (!text) return;
      const me = this.currentDoc?.players.find((p) => p.id === uid);
      void this.postChat(roomCode, text, false, me?.name ?? this.myName, me?.color ?? '#FF5E5B');
      return;
    }

    const roomRef = doc(db, 'rooms', roomCode);
    let systemNotice: string | null = null;
    let actionError: string | null = null;

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const data = snap.data() as FirestoreRoomDoc;
        const state = docToSnapshot(data);
        const actor = state.players.find((p) => p.id === uid);
        if (!actor) return;
        const isHost = data.hostUid === uid;

        if (type === 'lobby:mode') {
          if (!isHost || state.phase !== 'lobby' || !isValidMode(extra.mode)) return;
          const next = this.rebuildSeatsForMode(data, extra.mode);
          const nextMembers = next.players.filter((p) => !p.isBot).map((p) => p.id);
          tx.update(roomRef, {
            ...snapshotToMutableFields(next, data.hostUid, nextMembers),
            updatedAt: serverTimestamp(),
          });
          systemNotice = `Mode changed to ${MODE_INFO[extra.mode].label}.`;
          return;
        }

        if (type === 'lobby:timer') {
          if (!isHost || state.phase !== 'lobby' || !isValidTimer(extra.turnTimerSec)) return;
          tx.update(roomRef, { turnTimerSec: extra.turnTimerSec, updatedAt: serverTimestamp() });
          return;
        }

        if (type === 'lobby:series') {
          if (!isHost || state.phase !== 'lobby' || !isValidSeriesTarget(extra.seriesTarget)) return;
          tx.update(roomRef, { seriesTarget: extra.seriesTarget, updatedAt: serverTimestamp() });
          systemNotice = extra.seriesTarget === 2 ? 'Series format set to Best of 3.' : 'Series format set to Single Match.';
          return;
        }

        if (type === 'lobby:walls') {
          if (!isHost || state.phase !== 'lobby') return;
          const wallsEach = clampWallsEach(extra.wallsEach, state.mode);
          const nextPlayers = stripUndefined(state.players.map((p) => ({ ...p, wallsLeft: wallsEach })));
          tx.update(roomRef, { wallsEach, players: nextPlayers, updatedAt: serverTimestamp() });
          return;
        }

        if (type === 'lobby:rename') {
          if (state.phase !== 'lobby') return;
          const nextName = sanitizeText(extra.name, 20);
          if (!nextName || nextName === actor.name) return;
          this.myName = nextName;
          const nextPlayers = stripUndefined(state.players.map((p) => (p.id === uid ? { ...p, name: nextName } : p)));
          tx.update(roomRef, { players: nextPlayers, updatedAt: serverTimestamp() });
          systemNotice = `${actor.name} changed their name to ${nextName}.`;
          return;
        }

        if (type === 'lobby:add_bot') {
          if (!isHost || state.phase !== 'lobby') return;
          const openSeat = this.findFirstOpenSeatIndex(state);
          if (openSeat === null) return;
          const seatCfg = getSeatConfigs(state.mode).find((s) => s.seatIndex === openSeat)!;
          const botName = `${BOT_NAMES[(this.botCounter + state.players.length) % BOT_NAMES.length]} (Bot)`;
          this.botCounter++;
          const bot = createPlayerStateFromSeat(seatCfg, {
            id: `bot-${makeUuid()}`,
            name: botName,
            isBot: true,
            isHost: false,
            connected: true,
            mode: state.mode,
            wallsEach: clampWallsEach(state.wallsEach, state.mode),
          });
          const nextPlayers = stripUndefined([...state.players, bot].sort((a, b) => a.seatIndex - b.seatIndex));
          tx.update(roomRef, { players: nextPlayers, updatedAt: serverTimestamp() });
          systemNotice = `${botName} added to the match.`;
          return;
        }

        if (type === 'lobby:fill_bots') {
          if (!isHost || state.phase !== 'lobby') return;
          const wallsEach = clampWallsEach(state.wallsEach, state.mode);
          const nextPlayers = [...state.players];
          let added = 0;
          while (true) {
            const taken = new Set(nextPlayers.map((p) => p.seatIndex));
            const openCfg = getSeatConfigs(state.mode).find((c) => !taken.has(c.seatIndex));
            if (!openCfg) break;
            const botName = `${BOT_NAMES[(this.botCounter + nextPlayers.length) % BOT_NAMES.length]} (Bot)`;
            this.botCounter++;
            nextPlayers.push(
              createPlayerStateFromSeat(openCfg, {
                id: `bot-${makeUuid()}`,
                name: botName,
                isBot: true,
                isHost: false,
                connected: true,
                mode: state.mode,
                wallsEach,
              })
            );
            added++;
          }
          if (added === 0) return;
          tx.update(roomRef, {
            players: stripUndefined(nextPlayers.sort((a, b) => a.seatIndex - b.seatIndex)),
            updatedAt: serverTimestamp(),
          });
          systemNotice = `Filled ${added} open ${added === 1 ? 'seat' : 'seats'} with bots.`;
          return;
        }

        if (type === 'lobby:remove_player') {
          if (!isHost || state.phase !== 'lobby') return;
          const targetId = typeof extra.targetId === 'string' ? extra.targetId : '';
          const target = state.players.find((p) => p.id === targetId);
          if (!target || target.id === uid) return;
          const nextPlayers = stripUndefined(state.players.filter((p) => p.id !== targetId));
          const nextMembers = data.memberUids.filter((id) => id !== targetId);
          tx.update(roomRef, { players: nextPlayers, memberUids: nextMembers, updatedAt: serverTimestamp() });
          systemNotice = `${target.name} was removed from the lobby.`;
          return;
        }

        if (type === 'lobby:swap_seat') {
          if (!isHost || state.phase !== 'lobby') return;
          const seatA = Number(extra.seatA);
          const seatB = Number(extra.seatB);
          const configs = getSeatConfigs(state.mode);
          const cfgA = configs.find((c) => c.seatIndex === seatA);
          const cfgB = configs.find((c) => c.seatIndex === seatB);
          if (!cfgA || !cfgB || seatA === seatB) return;

          const wallsEach = clampWallsEach(state.wallsEach, state.mode);
          const nextPlayers = state.players
            .map((p) => {
              if (p.seatIndex === seatA) {
                return createPlayerStateFromSeat(cfgB, {
                  id: p.id,
                  name: p.name,
                  isBot: p.isBot,
                  isHost: p.isHost,
                  connected: true,
                  mode: state.mode,
                  wallsEach,
                });
              }
              if (p.seatIndex === seatB) {
                return createPlayerStateFromSeat(cfgA, {
                  id: p.id,
                  name: p.name,
                  isBot: p.isBot,
                  isHost: p.isHost,
                  connected: true,
                  mode: state.mode,
                  wallsEach,
                });
              }
              return p;
            })
            .sort((a, b) => a.seatIndex - b.seatIndex);

          tx.update(roomRef, { players: stripUndefined(nextPlayers), updatedAt: serverTimestamp() });
          return;
        }

        if (type === 'lobby:start') {
          if (!isHost || state.phase !== 'lobby') return;
          const required = MODE_INFO[state.mode].maxPlayers;
          if (state.players.length < required) {
            actionError = `Need ${required} players (or add bots) to start ${MODE_INFO[state.mode].label}.`;
            return;
          }
          const started = createNextRoundState(state, true);
          tx.update(roomRef, {
            ...snapshotToMutableFields(started, data.hostUid, data.memberUids),
            updatedAt: serverTimestamp(),
          });
          systemNotice = 'Match started! Race to your opposite edge.';
          return;
        }

        if (type === 'game:action') {
          const rawAction = extra.action as Record<string, unknown> | undefined;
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
            actionError = 'Invalid move payload.';
            return;
          }

          const res = applyGameAction(state, actor.seatIndex, action);
          if (!res.ok) {
            actionError = res.message;
            return;
          }

          tx.update(roomRef, {
            ...snapshotToMutableFields(res.state, data.hostUid, data.memberUids),
            updatedAt: serverTimestamp(),
          });

          if (res.state.phase === 'finished') {
            const w = res.state.players.find((p) => p.seatIndex === res.state.winnerSeat);
            systemNotice = res.state.winnerTeam
              ? `Team ${res.state.winnerTeam === 'ember' ? 'Ember' : 'Tide'} wins round ${res.state.roundNumber ?? 1}!`
              : `${w?.name ?? actor.name} wins round ${res.state.roundNumber ?? 1}!`;
          }
          return;
        }

        if (type === 'game:next_round') {
          if (!isHost) {
            actionError = 'Only the host can start the next round.';
            return;
          }
          const next = createNextRoundState(state, false);
          tx.update(roomRef, {
            ...snapshotToMutableFields(next, data.hostUid, data.memberUids),
            updatedAt: serverTimestamp(),
          });
          systemNotice = `Round ${next.roundNumber ?? 1} started!`;
          return;
        }

        if (type === 'game:restart') {
          if (!isHost) {
            actionError = 'Only the host can start a rematch.';
            return;
          }
          const next = createNextRoundState(state, true);
          tx.update(roomRef, {
            ...snapshotToMutableFields(next, data.hostUid, data.memberUids),
            updatedAt: serverTimestamp(),
          });
          systemNotice = 'New match started!';
          return;
        }

        if (type === 'game:to_lobby') {
          if (!isHost) return;
          const next = this.rebuildSeatsForMode(data, state.mode);
          const nextMembers = next.players.filter((p) => !p.isBot).map((p) => p.id);
          tx.update(roomRef, {
            ...snapshotToMutableFields(next, data.hostUid, nextMembers),
            updatedAt: serverTimestamp(),
          });
          systemNotice = 'Returned to lobby.';
          return;
        }

        if (type === 'game:resign') {
          if (state.phase !== 'playing') return;
          const next = recordRoundResignWin(state, actor);
          tx.update(roomRef, {
            ...snapshotToMutableFields(next, data.hostUid, data.memberUids),
            updatedAt: serverTimestamp(),
          });
          systemNotice = `${actor.name} resigned.`;
        }
      });

      if (actionError) {
        this.emit({ type: 'error', message: actionError });
      }
      if (systemNotice) {
        void this.postChat(roomCode, systemNotice, true);
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomCode}`);
      } catch {
        this.emit({ type: 'error', message: 'Action failed — please try again.' });
      }
    }
  }

  public leaveRoom() {
    this.intentionalLeave = true;
    const roomCode = this.roomCode;
    const uid = auth.currentUser?.uid;
    const cachedDoc = this.currentDoc;

    this.teardown();
    this.emit({ type: 'room:left' });

    if (!roomCode || !uid) return;
    void this.finalizeLeave(roomCode, uid, cachedDoc);
  }

  private async finalizeLeave(roomCode: string, uid: string, cachedDoc: FirestoreRoomDoc | null) {
    const roomRef = doc(db, 'rooms', roomCode);
    try {
      const otherHumans = (cachedDoc?.players ?? []).filter((p) => !p.isBot && p.id !== uid);
      if (cachedDoc && cachedDoc.hostUid === uid && otherHumans.length === 0) {
        await deleteDoc(roomRef);
        return;
      }

      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const data = snap.data() as FirestoreRoomDoc;
        const leaving = data.players.find((p) => p.id === uid);
        if (!leaving) return;

        const nextMembers = data.memberUids.filter((id) => id !== uid);
        const survivingHumans = data.players
          .filter((p) => !p.isBot && p.id !== uid)
          .sort((a, b) => a.seatIndex - b.seatIndex);

        if (survivingHumans.length === 0 && data.hostUid === uid) {
          tx.delete(roomRef);
          return;
        }

        const nextHostUid = data.hostUid === uid && survivingHumans.length > 0 ? survivingHumans[0].id : data.hostUid;

        if (data.phase === 'playing') {
          const nextPlayers = stripUndefined(
            data.players.map((p) =>
              p.id === uid
                ? {
                    ...p,
                    isBot: true,
                    isHost: false,
                    connected: true,
                    name: `${p.name.replace(/\s*\(Bot\)$/i, '')} (Bot)`,
                  }
                : { ...p, isHost: p.id === nextHostUid }
            )
          );
          tx.update(roomRef, {
            hostUid: nextHostUid,
            memberUids: nextMembers,
            players: nextPlayers,
            migrationEpoch: data.hostUid === uid ? (data.migrationEpoch ?? 0) + 1 : data.migrationEpoch ?? 0,
            updatedAt: serverTimestamp(),
          });
          return;
        }

        const nextPlayers = stripUndefined(
          data.players
            .filter((p) => p.id !== uid)
            .map((p) => ({ ...p, isHost: p.id === nextHostUid }))
        );
        tx.update(roomRef, {
          hostUid: nextHostUid,
          memberUids: nextMembers,
          players: nextPlayers,
          migrationEpoch: data.hostUid === uid ? (data.migrationEpoch ?? 0) + 1 : data.migrationEpoch ?? 0,
          updatedAt: serverTimestamp(),
        });
      });
    } catch {
      // Ignore cleanup errors after local exit
    }
  }
}

export const p2pClient = new BarrierP2PClient();
