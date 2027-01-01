export const DEFAULT_BOARD_SIZE = 9;
export const FOUR_PLAYER_BOARD_SIZE = 11;
export const MIN_WALLS_EACH = 3;
export const MAX_WALLS_EACH = 15;

export type GameMode = '1v1' | '1v1v1v1' | 'teams';
export type WallOrientation = 'h' | 'v';
export type GoalEdge = 'top' | 'bottom' | 'left' | 'right';
export type TeamId = 'ember' | 'tide';
export type TurnTimerOption = 0 | 30 | 60;
export type SeriesTarget = 1 | 2; // 1 = Single Match, 2 = Best of 3
export type RoomPhase = 'lobby' | 'playing' | 'finished';

export function getBoardSize(mode: GameMode): number {
  return mode === '1v1' ? DEFAULT_BOARD_SIZE : FOUR_PLAYER_BOARD_SIZE;
}

export function getMaxWallIndex(boardSize: number): number {
  return boardSize - 2;
}

export function clampWallsEach(val: unknown, mode: GameMode): number {
  const fallback = MODE_INFO[mode].wallsEach;
  const n = typeof val === 'number' ? Math.round(val) : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(MIN_WALLS_EACH, Math.min(MAX_WALLS_EACH, Math.round(n)));
}

export interface CellPos {
  r: number;
  c: number;
}

export interface Wall {
  r: number; // 0..boardSize-2 (anchor intersection row: wall sits below row r)
  c: number; // 0..boardSize-2 (anchor intersection col: wall sits right of col c)
  o: WallOrientation; // 'h' spans cols c & c+1 between rows r & r+1; 'v' spans rows r & r+1 between cols c & c+1
  placedBy: number; // seatIndex
}

export interface PlayerPalette {
  name: string;
  hex: string;
  dimBg: string;
  goalTint: string;
  ringHex: string;
  textClass: string;
}

export interface SeatConfig {
  seatIndex: number;
  label: string;
  start: CellPos;
  goalEdge: GoalEdge;
  goalLabel: string;
  goalArrow: string;
  palette: PlayerPalette;
  defaultTeam?: TeamId;
}

export interface PlayerState {
  seatIndex: number;
  id: string;
  name: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  team: TeamId | null;
  pos: CellPos;
  wallsLeft: number;
  goalEdge: GoalEdge;
  color: string;
  dimBg: string;
  goalTint: string;
  paletteName: string;
  goalLabel: string;
  goalArrow: string;
  movesCount: number;
  wallsPlaced: number;
  ready: boolean;
}

export interface LastAction {
  type: 'move' | 'wall' | 'timeout' | 'resign';
  seatIndex: number;
  from?: CellPos;
  to?: CellPos;
  isJump?: boolean;
  wall?: Wall;
  timestamp: number;
}

export interface GameSnapshot {
  roomCode: string;
  roomName: string;
  hasPasscode: boolean;
  mode: GameMode;
  boardSize?: number; // 9 for 1v1, 11 for 4-player modes
  wallsEach?: number; // configurable barrier limit per player (3..15)
  phase: RoomPhase;
  turnTimerSec: TurnTimerOption;
  turnDeadline: number | null;
  players: PlayerState[];
  walls: Wall[];
  activeSeat: number; // seatIndex whose turn it is
  turnNumber: number;
  winnerSeat: number | null;
  winnerTeam: TeamId | null;
  winReason: 'goal' | 'resign' | 'forfeit' | null;
  seriesTarget?: SeriesTarget;
  roundNumber?: number;
  seriesWins?: Record<string, number>;
  seriesComplete?: boolean;
  migrationEpoch?: number;
  lastAction: LastAction | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  color: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface RoomSummary {
  roomCode: string;
  roomName: string;
  mode: GameMode;
  phase: RoomPhase;
  hasPasscode: boolean;
  playerCount: number;
  humanCount: number;
  maxPlayers: number;
  hostName: string;
  turnTimerSec: TurnTimerOption;
}

export type GameAction =
  | { type: 'move'; to: CellPos }
  | { type: 'wall'; r: number; c: number; o: WallOrientation };

export type WallValidationError =
  | 'OUT_OF_BOUNDS'
  | 'NO_WALLS_LEFT'
  | 'OVERLAPS_WALL'
  | 'CROSSES_WALL'
  | 'TRAPS_PLAYER';

export const TEAM_META: Record<
  TeamId,
  { name: string; hex: string; softBg: string; border: string; shape: 'diamond' | 'shield' }
> = {
  ember: {
    name: 'Team Ember',
    hex: '#FF6B5B',
    softBg: 'rgba(255, 107, 91, 0.14)',
    border: 'rgba(255, 107, 91, 0.42)',
    shape: 'diamond',
  },
  tide: {
    name: 'Team Tide',
    hex: '#1CC8F2',
    softBg: 'rgba(28, 200, 242, 0.14)',
    border: 'rgba(28, 200, 242, 0.42)',
    shape: 'shield',
  },
};

export const SEAT_PALETTES: PlayerPalette[] = [
  {
    name: 'Coral',
    hex: '#FF5E5B',
    dimBg: 'rgba(255, 94, 91, 0.16)',
    goalTint: 'rgba(255, 94, 91, 0.22)',
    ringHex: '#FF9A98',
    textClass: 'text-[#FF7875]',
  },
  {
    name: 'Sky',
    hex: '#1CC8F2',
    dimBg: 'rgba(28, 200, 242, 0.15)',
    goalTint: 'rgba(28, 200, 242, 0.22)',
    ringHex: '#7DE2FA',
    textClass: 'text-[#4CD6F6]',
  },
  {
    name: 'Amber',
    hex: '#F5A623',
    dimBg: 'rgba(245, 166, 35, 0.15)',
    goalTint: 'rgba(245, 166, 35, 0.22)',
    ringHex: '#F9CA74',
    textClass: 'text-[#F7B94B]',
  },
  {
    name: 'Mint',
    hex: '#10B981',
    dimBg: 'rgba(16, 185, 129, 0.15)',
    goalTint: 'rgba(16, 185, 129, 0.22)',
    ringHex: '#6EE7B7',
    textClass: 'text-[#34D399]',
  },
];

export const MODE_INFO: Record<
  GameMode,
  { label: string; shortLabel: string; maxPlayers: number; wallsEach: number; boardSize: number; summary: string }
> = {
  '1v1': {
    label: '1v1 Duel',
    shortLabel: '1v1',
    maxPlayers: 2,
    wallsEach: 10,
    boardSize: 9,
    summary: '9×9 grid · 2 players · 10 barriers each · Race across',
  },
  '1v1v1v1': {
    label: '1v1v1v1 Free-For-All',
    shortLabel: 'FFA',
    maxPlayers: 4,
    wallsEach: 6,
    boardSize: 11,
    summary: 'Spacious 11×11 grid · 4 players · 6 barriers each · Perfectly symmetric',
  },
  teams: {
    label: '2v2 Teams',
    shortLabel: '2v2',
    maxPlayers: 4,
    wallsEach: 6,
    boardSize: 11,
    summary: 'Spacious 11×11 grid · Team Ember vs Team Tide · 6 barriers each',
  },
};

export function getSeatConfigs(mode: GameMode): SeatConfig[] {
  const size = getBoardSize(mode);
  const last = size - 1;
  const mid = Math.floor(size / 2);

  if (mode === '1v1') {
    return [
      {
        seatIndex: 0,
        label: 'South',
        start: { r: last, c: mid },
        goalEdge: 'top',
        goalLabel: 'Reach Top',
        goalArrow: '↑',
        palette: SEAT_PALETTES[0], // Coral
      },
      {
        seatIndex: 1,
        label: 'North',
        start: { r: 0, c: mid },
        goalEdge: 'bottom',
        goalLabel: 'Reach Bottom',
        goalArrow: '↓',
        palette: SEAT_PALETTES[1], // Sky
      },
    ];
  }

  if (mode === 'teams') {
    // Perfectly symmetric 11x11: every pawn starts exactly 10 steps from its goal edge
    // Team Ember: South (Coral) & North (Amber)
    // Team Tide: West (Sky) & East (Mint)
    return [
      {
        seatIndex: 0,
        label: 'South',
        start: { r: last, c: mid },
        goalEdge: 'top',
        goalLabel: 'Reach Top',
        goalArrow: '↑',
        palette: SEAT_PALETTES[0], // Coral (Ember)
        defaultTeam: 'ember',
      },
      {
        seatIndex: 1,
        label: 'West',
        start: { r: mid, c: 0 },
        goalEdge: 'right',
        goalLabel: 'Reach Right',
        goalArrow: '→',
        palette: SEAT_PALETTES[1], // Sky (Tide)
        defaultTeam: 'tide',
      },
      {
        seatIndex: 2,
        label: 'North',
        start: { r: 0, c: mid },
        goalEdge: 'bottom',
        goalLabel: 'Reach Bottom',
        goalArrow: '↓',
        palette: SEAT_PALETTES[2], // Amber (Ember)
        defaultTeam: 'ember',
      },
      {
        seatIndex: 3,
        label: 'East',
        start: { r: mid, c: last },
        goalEdge: 'left',
        goalLabel: 'Reach Left',
        goalArrow: '←',
        palette: SEAT_PALETTES[3], // Mint (Tide)
        defaultTeam: 'tide',
      },
    ];
  }

  // 1v1v1v1 clockwise turn order on balanced 11x11 grid
  return [
    {
      seatIndex: 0,
      label: 'South',
      start: { r: last, c: mid },
      goalEdge: 'top',
      goalLabel: 'Reach Top',
      goalArrow: '↑',
      palette: SEAT_PALETTES[0], // Coral
    },
    {
      seatIndex: 1,
      label: 'West',
      start: { r: mid, c: 0 },
      goalEdge: 'right',
      goalLabel: 'Reach Right',
      goalArrow: '→',
      palette: SEAT_PALETTES[1], // Sky
    },
    {
      seatIndex: 2,
      label: 'North',
      start: { r: 0, c: mid },
      goalEdge: 'bottom',
      goalLabel: 'Reach Bottom',
      goalArrow: '↓',
      palette: SEAT_PALETTES[2], // Amber
    },
    {
      seatIndex: 3,
      label: 'East',
      start: { r: mid, c: last },
      goalEdge: 'left',
      goalLabel: 'Reach Left',
      goalArrow: '←',
      palette: SEAT_PALETTES[3], // Mint
    },
  ];
}

export function createPlayerStateFromSeat(
  seat: SeatConfig,
  opts: {
    id: string;
    name: string;
    isBot: boolean;
    isHost: boolean;
    connected: boolean;
    mode: GameMode;
    wallsEach?: number;
  }
): PlayerState {
  const wallsCount = opts.wallsEach !== undefined ? clampWallsEach(opts.wallsEach, opts.mode) : MODE_INFO[opts.mode].wallsEach;
  return {
    seatIndex: seat.seatIndex,
    id: opts.id,
    name: opts.name,
    isBot: opts.isBot,
    isHost: opts.isHost,
    connected: opts.connected,
    team: opts.mode === 'teams' ? seat.defaultTeam ?? null : null,
    pos: { ...seat.start },
    wallsLeft: wallsCount,
    goalEdge: seat.goalEdge,
    color: seat.palette.hex,
    dimBg: seat.palette.dimBg,
    goalTint: seat.palette.goalTint,
    paletteName: seat.palette.name,
    goalLabel: seat.goalLabel,
    goalArrow: seat.goalArrow,
    movesCount: 0,
    wallsPlaced: 0,
    ready: true,
  };
}

export function isGoalCell(pos: CellPos, goalEdge: GoalEdge, boardSize = DEFAULT_BOARD_SIZE): boolean {
  switch (goalEdge) {
    case 'top':
      return pos.r === 0;
    case 'bottom':
      return pos.r === boardSize - 1;
    case 'left':
      return pos.c === 0;
    case 'right':
      return pos.c === boardSize - 1;
  }
}

export function isInsideBoard(r: number, c: number, boardSize = DEFAULT_BOARD_SIZE): boolean {
  return r >= 0 && r < boardSize && c >= 0 && c < boardSize;
}

/**
 * Checks if a single orthogonal step from (r1, c1) to adjacent (r2, c2) is blocked by any wall.
 */
export function isEdgeBlocked(
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  walls: Wall[],
  boardSize = DEFAULT_BOARD_SIZE
): boolean {
  if (!isInsideBoard(r2, c2, boardSize)) return true;
  const dr = r2 - r1;
  const dc = c2 - c1;
  if (Math.abs(dr) + Math.abs(dc) !== 1) return true;

  if (dr === -1) {
    const wallRow = r1 - 1;
    return walls.some(
      (w) => w.o === 'h' && w.r === wallRow && (w.c === c1 || w.c === c1 - 1)
    );
  }
  if (dr === 1) {
    const wallRow = r1;
    return walls.some(
      (w) => w.o === 'h' && w.r === wallRow && (w.c === c1 || w.c === c1 - 1)
    );
  }
  if (dc === -1) {
    const wallCol = c1 - 1;
    return walls.some(
      (w) => w.o === 'v' && w.c === wallCol && (w.r === r1 || w.r === r1 - 1)
    );
  }
  if (dc === 1) {
    const wallCol = c1;
    return walls.some(
      (w) => w.o === 'v' && w.c === wallCol && (w.r === r1 || w.r === r1 - 1)
    );
  }
  return true;
}

const ORTHO_DIRS: ReadonlyArray<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/**
 * BFS shortest path length from start to goalEdge, ignoring other pawns (classic Quoridor no-trap rule).
 */
export function getShortestPathDistance(
  start: CellPos,
  goalEdge: GoalEdge,
  walls: Wall[],
  boardSize = DEFAULT_BOARD_SIZE
): number {
  if (isGoalCell(start, goalEdge, boardSize)) return 0;

  const total = boardSize * boardSize;
  const visited = new Uint8Array(total);
  const queueR = new Int8Array(total);
  const queueC = new Int8Array(total);
  const queueD = new Int16Array(total);

  let head = 0;
  let tail = 0;
  visited[start.r * boardSize + start.c] = 1;
  queueR[tail] = start.r;
  queueC[tail] = start.c;
  queueD[tail] = 0;
  tail++;

  while (head < tail) {
    const r = queueR[head];
    const c = queueC[head];
    const d = queueD[head];
    head++;

    for (let i = 0; i < 4; i++) {
      const nr = r + ORTHO_DIRS[i][0];
      const nc = c + ORTHO_DIRS[i][1];
      if (!isInsideBoard(nr, nc, boardSize)) continue;
      const idx = nr * boardSize + nc;
      if (visited[idx]) continue;
      if (isEdgeBlocked(r, c, nr, nc, walls, boardSize)) continue;

      if (isGoalCell({ r: nr, c: nc }, goalEdge, boardSize)) {
        return d + 1;
      }
      visited[idx] = 1;
      queueR[tail] = nr;
      queueC[tail] = nc;
      queueD[tail] = d + 1;
      tail++;
    }
  }

  return Infinity;
}

/**
 * Returns one shortest path (list of cells including start and goal).
 */
export function getShortestPathCells(
  start: CellPos,
  goalEdge: GoalEdge,
  walls: Wall[],
  boardSize = DEFAULT_BOARD_SIZE
): CellPos[] {
  if (isGoalCell(start, goalEdge, boardSize)) return [{ ...start }];

  const total = boardSize * boardSize;
  const visited = new Uint8Array(total);
  const parent = new Int16Array(total).fill(-1);
  const queue: number[] = [];

  const startIdx = start.r * boardSize + start.c;
  visited[startIdx] = 1;
  queue.push(startIdx);

  let goalIdx = -1;
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    const r = Math.floor(curr / boardSize);
    const c = curr % boardSize;

    for (let i = 0; i < 4; i++) {
      const nr = r + ORTHO_DIRS[i][0];
      const nc = c + ORTHO_DIRS[i][1];
      if (!isInsideBoard(nr, nc, boardSize)) continue;
      const next = nr * boardSize + nc;
      if (visited[next]) continue;
      if (isEdgeBlocked(r, c, nr, nc, walls, boardSize)) continue;

      visited[next] = 1;
      parent[next] = curr;
      if (isGoalCell({ r: nr, c: nc }, goalEdge, boardSize)) {
        goalIdx = next;
        break;
      }
      queue.push(next);
    }
    if (goalIdx !== -1) break;
  }

  if (goalIdx === -1) return [];
  const path: CellPos[] = [];
  let cur = goalIdx;
  while (cur !== -1) {
    path.push({ r: Math.floor(cur / boardSize), c: cur % boardSize });
    cur = parent[cur];
  }
  path.reverse();
  return path;
}

/**
 * Returns all legal destination cells for the pawn at seatIndex.
 */
export function getLegalMoves(
  seatIndex: number,
  players: PlayerState[],
  walls: Wall[],
  boardSize = DEFAULT_BOARD_SIZE
): CellPos[] {
  const me = players.find((p) => p.seatIndex === seatIndex);
  if (!me) return [];

  const occupied = new Set<string>();
  for (const p of players) {
    if (p.seatIndex !== seatIndex) {
      occupied.add(`${p.pos.r},${p.pos.c}`);
    }
  }

  const legalMap = new Map<string, CellPos>();
  const add = (r: number, c: number) => {
    const key = `${r},${c}`;
    if (!occupied.has(key) && isInsideBoard(r, c, boardSize)) {
      legalMap.set(key, { r, c });
    }
  };

  for (const [dr, dc] of ORTHO_DIRS) {
    const nr = me.pos.r + dr;
    const nc = me.pos.c + dc;
    if (!isInsideBoard(nr, nc, boardSize)) continue;
    if (isEdgeBlocked(me.pos.r, me.pos.c, nr, nc, walls, boardSize)) continue;

    if (!occupied.has(`${nr},${nc}`)) {
      add(nr, nc);
    } else {
      const jr = nr + dr;
      const jc = nc + dc;
      const canJumpStraight =
        isInsideBoard(jr, jc, boardSize) &&
        !isEdgeBlocked(nr, nc, jr, jc, walls, boardSize) &&
        !occupied.has(`${jr},${jc}`);

      if (canJumpStraight) {
        add(jr, jc);
      } else {
        const perpDirs: ReadonlyArray<[number, number]> =
          dr !== 0
            ? [
                [0, -1],
                [0, 1],
              ]
            : [
                [-1, 0],
                [1, 0],
              ];
        for (const [pdr, pdc] of perpDirs) {
          const sr = nr + pdr;
          const sc = nc + pdc;
          if (!isInsideBoard(sr, sc, boardSize)) continue;
          if (isEdgeBlocked(nr, nc, sr, sc, walls, boardSize)) continue;
          if (!occupied.has(`${sr},${sc}`)) {
            add(sr, sc);
          }
        }
      }
    }
  }

  return Array.from(legalMap.values());
}

/**
 * Validates whether a barrier can be placed at (r, c, o) by seatIndex.
 */
export function validateWallPlacement(
  r: number,
  c: number,
  o: WallOrientation,
  seatIndex: number,
  players: PlayerState[],
  walls: Wall[],
  checkInventory = true,
  boardSize = DEFAULT_BOARD_SIZE
): { valid: true } | { valid: false; reason: WallValidationError; message: string; trappedSeats?: number[] } {
  const maxIdx = getMaxWallIndex(boardSize);
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r > maxIdx || c < 0 || c > maxIdx) {
    return { valid: false, reason: 'OUT_OF_BOUNDS', message: 'Barrier outside board bounds' };
  }
  if (o !== 'h' && o !== 'v') {
    return { valid: false, reason: 'OUT_OF_BOUNDS', message: 'Invalid barrier shape' };
  }

  if (checkInventory) {
    const player = players.find((p) => p.seatIndex === seatIndex);
    if (!player || player.wallsLeft <= 0) {
      return { valid: false, reason: 'NO_WALLS_LEFT', message: 'No barriers remaining' };
    }
  }

  for (const w of walls) {
    if (w.o === o) {
      if (w.r === r && w.c === c) {
        return { valid: false, reason: 'OVERLAPS_WALL', message: 'Overlaps an existing barrier' };
      }
      if (o === 'h' && w.r === r && Math.abs(w.c - c) === 1) {
        return { valid: false, reason: 'OVERLAPS_WALL', message: 'Overlaps an existing barrier' };
      }
      if (o === 'v' && w.c === c && Math.abs(w.r - r) === 1) {
        return { valid: false, reason: 'OVERLAPS_WALL', message: 'Overlaps an existing barrier' };
      }
    } else if (w.r === r && w.c === c) {
      return { valid: false, reason: 'CROSSES_WALL', message: 'Cannot cross another barrier' };
    }
  }

  const nextWalls: Wall[] = [...walls, { r, c, o, placedBy: seatIndex }];
  const trappedSeats: number[] = [];
  for (const p of players) {
    if (getShortestPathDistance(p.pos, p.goalEdge, nextWalls, boardSize) === Infinity) {
      trappedSeats.push(p.seatIndex);
    }
  }

  if (trappedSeats.length > 0) {
    const names = trappedSeats
      .map((idx) => players.find((p) => p.seatIndex === idx)?.name ?? `Player ${idx + 1}`)
      .join(', ');
    return {
      valid: false,
      reason: 'TRAPS_PLAYER',
      message: `Cannot trap ${names} — leave at least one open path`,
      trappedSeats,
    };
  }

  return { valid: true };
}

export function getNextActiveSeat(players: PlayerState[], currentSeat: number): number {
  const ordered = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const idx = ordered.findIndex((p) => p.seatIndex === currentSeat);
  if (idx === -1) return ordered[0]?.seatIndex ?? 0;
  return ordered[(idx + 1) % ordered.length].seatIndex;
}

export function applyGameAction(
  state: GameSnapshot,
  seatIndex: number,
  action: GameAction
): { ok: true; state: GameSnapshot } | { ok: false; message: string } {
  const boardSize = state.boardSize ?? getBoardSize(state.mode);
  if (state.phase !== 'playing') {
    return { ok: false, message: 'Match is not active' };
  }
  if (state.activeSeat !== seatIndex) {
    return { ok: false, message: 'Wait for your turn' };
  }

  const playerIdx = state.players.findIndex((p) => p.seatIndex === seatIndex);
  if (playerIdx === -1) {
    return { ok: false, message: 'Player not found' };
  }
  const player = state.players[playerIdx];
  const now = Date.now();

  if (action.type === 'move') {
    const legal = getLegalMoves(seatIndex, state.players, state.walls, boardSize);
    const isLegal = legal.some((m) => m.r === action.to.r && m.c === action.to.c);
    if (!isLegal) {
      return { ok: false, message: 'Illegal pawn move' };
    }

    const from = { ...player.pos };
    const isJump = Math.abs(action.to.r - from.r) + Math.abs(action.to.c - from.c) > 1;
    const nextPlayers = state.players.map((p, i) =>
      i === playerIdx
        ? { ...p, pos: { r: action.to.r, c: action.to.c }, movesCount: p.movesCount + 1 }
        : p
    );

    const won = isGoalCell(action.to, player.goalEdge, boardSize);
    const nextTurnDeadline =
      !won && state.turnTimerSec > 0 ? now + state.turnTimerSec * 1000 : null;

    let seriesWins = state.seriesWins ?? {};
    let seriesComplete = false;
    const seriesTarget: SeriesTarget = state.seriesTarget ?? 1;
    if (won) {
      const winnerKey = state.mode === 'teams' && player.team ? player.team : player.id;
      const updatedWins = (seriesWins[winnerKey] ?? 0) + 1;
      seriesWins = { ...seriesWins, [winnerKey]: updatedWins };
      seriesComplete = updatedWins >= seriesTarget;
    }

    return {
      ok: true,
      state: {
        ...state,
        boardSize,
        players: nextPlayers,
        activeSeat: won ? state.activeSeat : getNextActiveSeat(nextPlayers, seatIndex),
        turnNumber: state.turnNumber + 1,
        phase: won ? 'finished' : 'playing',
        winnerSeat: won ? seatIndex : null,
        winnerTeam: won && state.mode === 'teams' ? player.team : null,
        winReason: won ? 'goal' : null,
        seriesTarget,
        roundNumber: state.roundNumber ?? 1,
        seriesWins,
        seriesComplete: won ? seriesComplete : false,
        turnDeadline: nextTurnDeadline,
        lastAction: {
          type: 'move',
          seatIndex,
          from,
          to: { r: action.to.r, c: action.to.c },
          isJump,
          timestamp: now,
        },
      },
    };
  }

  const validation = validateWallPlacement(
    action.r,
    action.c,
    action.o,
    seatIndex,
    state.players,
    state.walls,
    true,
    boardSize
  );
  if (!validation.valid) {
    return { ok: false, message: validation.message };
  }

  const wall: Wall = { r: action.r, c: action.c, o: action.o, placedBy: seatIndex };
  const nextWalls = [...state.walls, wall];
  const nextPlayers = state.players.map((p, i) =>
    i === playerIdx
      ? { ...p, wallsLeft: p.wallsLeft - 1, wallsPlaced: p.wallsPlaced + 1 }
      : p
  );
  const nextTurnDeadline = state.turnTimerSec > 0 ? now + state.turnTimerSec * 1000 : null;

  return {
    ok: true,
    state: {
      ...state,
      boardSize,
      players: nextPlayers,
      walls: nextWalls,
      activeSeat: getNextActiveSeat(nextPlayers, seatIndex),
      turnNumber: state.turnNumber + 1,
      turnDeadline: nextTurnDeadline,
      lastAction: {
        type: 'wall',
        seatIndex,
        wall,
        timestamp: now,
      },
    },
  };
}

/**
 * Smart tactical AI Bot for Barrier (scales cleanly to 9x9 and 11x11!).
 */
export function chooseBotAction(state: GameSnapshot, seatIndex: number): GameAction {
  const boardSize = state.boardSize ?? getBoardSize(state.mode);
  const maxWallIdx = getMaxWallIndex(boardSize);
  const mid = Math.floor(boardSize / 2);

  const me = state.players.find((p) => p.seatIndex === seatIndex);
  if (!me) {
    return { type: 'move', to: { r: mid, c: mid } };
  }

  const legalMoves = getLegalMoves(seatIndex, state.players, state.walls, boardSize);
  if (legalMoves.length === 0) {
    return { type: 'move', to: me.pos };
  }

  for (const m of legalMoves) {
    if (isGoalCell(m, me.goalEdge, boardSize)) {
      return { type: 'move', to: m };
    }
  }

  const myCurrentDist = getShortestPathDistance(me.pos, me.goalEdge, state.walls, boardSize);

  let bestMove = legalMoves[0];
  let bestMoveScore = -Infinity;
  for (const m of legalMoves) {
    const d = getShortestPathDistance(m, me.goalEdge, state.walls, boardSize);
    const stepDelta = myCurrentDist - d;
    const isJump = Math.abs(m.r - me.pos.r) + Math.abs(m.c - me.pos.c) > 1;
    const centerDist = Math.abs(m.r - mid) + Math.abs(m.c - mid);
    const jitter = (Math.random() - 0.5) * 0.25;
    const score = stepDelta * 3.0 - d * 0.35 + (isJump ? 0.45 : 0) - centerDist * 0.04 + jitter;
    if (score > bestMoveScore) {
      bestMoveScore = score;
      bestMove = m;
    }
  }

  const opponents = state.players.filter(
    (p) =>
      p.seatIndex !== seatIndex &&
      !(state.mode === 'teams' && me.team && p.team === me.team)
  );
  const allies = state.players.filter(
    (p) => state.mode === 'teams' && me.team && p.team === me.team
  );

  const oppDists = opponents.map((o) => ({
    player: o,
    dist: getShortestPathDistance(o.pos, o.goalEdge, state.walls, boardSize),
    path: getShortestPathCells(o.pos, o.goalEdge, state.walls, boardSize),
  }));
  oppDists.sort((a, b) => a.dist - b.dist);
  const leader = oppDists[0];

  const myLeadDist =
    state.mode === 'teams'
      ? Math.min(...allies.map((a) => getShortestPathDistance(a.pos, a.goalEdge, state.walls, boardSize)))
      : myCurrentDist;

  const shouldConsiderWall =
    me.wallsLeft > 0 &&
    leader &&
    (leader.dist <= 3 || leader.dist <= myLeadDist + 1 || (state.turnNumber > 2 && Math.random() < 0.48));

  if (shouldConsiderWall && leader) {
    const candidateKeys = new Set<string>();
    const stepsToInspect = Math.min(4, Math.max(1, leader.path.length - 1));
    for (let i = 0; i < stepsToInspect; i++) {
      const cell = leader.path[i];
      for (let dr = -1; dr <= 0; dr++) {
        for (let dc = -1; dc <= 0; dc++) {
          const wr = cell.r + dr;
          const wc = cell.c + dc;
          if (wr >= 0 && wr <= maxWallIdx && wc >= 0 && wc <= maxWallIdx) {
            candidateKeys.add(`${wr},${wc},h`);
            candidateKeys.add(`${wr},${wc},v`);
          }
        }
      }
    }

    let bestWall: { r: number; c: number; o: WallOrientation } | null = null;
    let bestGain = 0;

    for (const key of candidateKeys) {
      const [rs, cs, oRaw] = key.split(',');
      const r = Number(rs);
      const c = Number(cs);
      const o = oRaw as WallOrientation;

      const check = validateWallPlacement(r, c, o, seatIndex, state.players, state.walls, true, boardSize);
      if (!check.valid) continue;

      const testWalls: Wall[] = [...state.walls, { r, c, o, placedBy: seatIndex }];
      const newLeaderDist = getShortestPathDistance(leader.player.pos, leader.player.goalEdge, testWalls, boardSize);
      const leaderDelta = newLeaderDist - leader.dist;

      let oppDeltaSum = 0;
      for (const od of oppDists) {
        oppDeltaSum += getShortestPathDistance(od.player.pos, od.player.goalEdge, testWalls, boardSize) - od.dist;
      }

      let allyPenalty = 0;
      for (const a of allies) {
        const prev = getShortestPathDistance(a.pos, a.goalEdge, state.walls, boardSize);
        const next = getShortestPathDistance(a.pos, a.goalEdge, testWalls, boardSize);
        if (next > prev) allyPenalty += (next - prev) * 1.4;
      }
      if (state.mode !== 'teams') {
        const nextMyDist = getShortestPathDistance(me.pos, me.goalEdge, testWalls, boardSize);
        if (nextMyDist > myCurrentDist) {
          allyPenalty += (nextMyDist - myCurrentDist) * 1.3;
        }
      }

      const netGain = leaderDelta * 1.6 + (oppDeltaSum - leaderDelta) * 0.7 - allyPenalty;
      const noise = Math.random() * 0.18;
      if (netGain + noise > bestGain) {
        bestGain = netGain + noise;
        bestWall = { r, c, o };
      }
    }

    const threshold = leader.dist <= 2 ? 1.0 : leader.dist <= myLeadDist ? 1.7 : 2.5;
    if (bestWall && bestGain >= threshold) {
      return { type: 'wall', r: bestWall.r, c: bestWall.c, o: bestWall.o };
    }
  }

  return { type: 'move', to: bestMove };
}

export function recordRoundResignWin(state: GameSnapshot, resigningPlayer: PlayerState): GameSnapshot {
  const opponents = state.players.filter((p) =>
    state.mode === 'teams' ? p.team !== resigningPlayer.team : p.seatIndex !== resigningPlayer.seatIndex
  );
  const winner = opponents[0] ?? state.players[0];
  const winnerKey = state.mode === 'teams' && winner.team ? winner.team : winner.id;
  const seriesTarget: SeriesTarget = state.seriesTarget ?? 1;
  const prevWins = state.seriesWins ?? {};
  const nextCount = (prevWins[winnerKey] ?? 0) + 1;
  return {
    ...state,
    phase: 'finished',
    winnerSeat: winner.seatIndex,
    winnerTeam: state.mode === 'teams' ? winner.team : null,
    winReason: 'resign',
    seriesTarget,
    roundNumber: state.roundNumber ?? 1,
    seriesWins: { ...prevWins, [winnerKey]: nextCount },
    seriesComplete: nextCount >= seriesTarget,
    turnDeadline: null,
    lastAction: { type: 'resign', seatIndex: resigningPlayer.seatIndex, timestamp: Date.now() },
  };
}

export function createNextRoundState(state: GameSnapshot, resetSeries = false): GameSnapshot {
  const configs = getSeatConfigs(state.mode);
  const wallsEach = clampWallsEach(state.wallsEach, state.mode);
  const nextPlayers = state.players
    .map((p) => {
      const seat = configs.find((c) => c.seatIndex === p.seatIndex) ?? configs[0];
      return createPlayerStateFromSeat(seat, {
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        isHost: p.isHost,
        connected: p.connected,
        mode: state.mode,
        wallsEach,
      });
    })
    .sort((a, b) => a.seatIndex - b.seatIndex);

  const nextRound = resetSeries ? 1 : (state.roundNumber ?? 1) + 1;
  const starterIdx = (nextRound - 1) % Math.max(1, nextPlayers.length);
  const now = Date.now();
  return {
    ...state,
    boardSize: getBoardSize(state.mode),
    wallsEach,
    players: nextPlayers,
    walls: [],
    activeSeat: nextPlayers[starterIdx]?.seatIndex ?? 0,
    turnNumber: 1,
    winnerSeat: null,
    winnerTeam: null,
    winReason: null,
    seriesTarget: state.seriesTarget ?? 1,
    roundNumber: nextRound,
    seriesWins: resetSeries ? {} : state.seriesWins ?? {},
    seriesComplete: false,
    phase: 'playing',
    turnDeadline: state.turnTimerSec > 0 ? now + state.turnTimerSec * 1000 : null,
    lastAction: null,
  };
}

export function createInitialLocalGame(
  mode: GameMode,
  humanName: string,
  turnTimerSec: TurnTimerOption = 0,
  seriesTarget: SeriesTarget = 1,
  wallsEach?: number
): GameSnapshot {
  const boardSize = getBoardSize(mode);
  const resolvedWalls = wallsEach !== undefined ? clampWallsEach(wallsEach, mode) : MODE_INFO[mode].wallsEach;
  const seats = getSeatConfigs(mode);
  const botNames = ['Vex', 'Kira', 'Nova', 'Zed'];
  const players = seats.map((seat, idx) =>
    createPlayerStateFromSeat(seat, {
      id: idx === 0 ? 'local-human' : `local-bot-${idx}`,
      name: idx === 0 ? humanName.trim() || 'You' : `${botNames[idx - 1]} (Bot)`,
      isBot: idx !== 0,
      isHost: idx === 0,
      connected: true,
      mode,
      wallsEach: resolvedWalls,
    })
  );

  return {
    roomCode: 'LOCAL',
    roomName: `${MODE_INFO[mode].label} vs Bots`,
    hasPasscode: false,
    mode,
    boardSize,
    wallsEach: resolvedWalls,
    phase: 'playing',
    turnTimerSec,
    turnDeadline: turnTimerSec > 0 ? Date.now() + turnTimerSec * 1000 : null,
    players,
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
  };
}

export function getRoomSummary(state: GameSnapshot): RoomSummary {
  const host = state.players.find((p) => p.isHost) ?? state.players[0];
  return {
    roomCode: state.roomCode,
    roomName: state.roomName,
    mode: state.mode,
    phase: state.phase,
    hasPasscode: state.hasPasscode,
    playerCount: state.players.length,
    humanCount: state.players.filter((p) => !p.isBot).length,
    maxPlayers: MODE_INFO[state.mode].maxPlayers,
    hostName: host?.name ?? 'Host',
    turnTimerSec: state.turnTimerSec,
  };
}
