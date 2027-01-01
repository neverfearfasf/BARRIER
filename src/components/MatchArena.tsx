import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Flag,
  GripHorizontal,
  HelpCircle,
  LogOut,
  MessageSquare,
  Palette,
  RotateCcw,
  Route,
  Send,
  Trophy,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CellPos,
  ChatMessage,
  GameSnapshot,
  getBoardSize,
  MODE_INFO,
  TEAM_META,
  validateWallPlacement,
  WallOrientation,
} from '../../shared/gameEngine';
import { BoardTheme } from '../lib/themes';
import { Board, DragWallState, getNearestWallAnchorFromClient } from './Board';
import { NeverfearLogo, TeamBadgeIcon } from './BrandMark';
import { PlayerHudBar } from './PlayerHudBar';

const ZOOM_LEVELS = [1, 1.25, 1.5, 1.75] as const;

interface MatchArenaProps {
  game: GameSnapshot;
  myPlayerId: string;
  isOnline: boolean;
  chat: ChatMessage[];
  muted: boolean;
  theme: BoardTheme;
  onCycleTheme: () => void;
  onToggleMute: () => void;
  onMove: (to: CellPos) => void;
  onPlaceWall: (r: number, c: number, o: WallOrientation) => void;
  onInvalidWall: (message: string) => void;
  onRestart: () => void;
  onNextRound: () => void;
  onBackToLobby: () => void;
  onExit: () => void;
  onResign: () => void;
  onSendChat: (text: string) => void;
  onOpenHowToPlay: () => void;
}

export function MatchArena({
  game,
  myPlayerId,
  isOnline,
  chat,
  muted,
  theme,
  onCycleTheme,
  onToggleMute,
  onMove,
  onPlaceWall,
  onInvalidWall,
  onRestart,
  onNextRound,
  onBackToLobby,
  onExit,
  onResign,
  onSendChat,
  onOpenHowToPlay,
}: MatchArenaProps) {
  const [wallMode, setWallMode] = useState<WallOrientation | null>(null);
  const [dragWall, setDragWall] = useState<DragWallState | null>(null);
  const [showPathHint, setShowPathHint] = useState(false);
  const [previewWarning, setPreviewWarning] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [zoomIdx, setZoomIdx] = useState(0);
  const zoom = ZOOM_LEVELS[zoomIdx];

  const lastChatLenRef = useRef(chat.length);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const boardSvgRef = useRef<SVGSVGElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; orientation: WallOrientation } | null>(null);
  const dragWallRef = useRef<DragWallState | null>(null);
  dragWallRef.current = dragWall;

  useEffect(() => {
    setZoomIdx(0);
  }, [game.roomCode]);

  const boardSize = game.boardSize ?? getBoardSize(game.mode);
  const me = game.players.find((p) => p.id === myPlayerId) ?? null;
  const mySeat = me?.seatIndex ?? null;
  const isHost = Boolean(me?.isHost);
  const activePlayer = game.players.find((p) => p.seatIndex === game.activeSeat) ?? game.players[0];
  const isMyTurn = game.phase === 'playing' && mySeat !== null && game.activeSeat === mySeat;

  // Confetti pieces shown cleanly when match finishes
  const confetti = useMemo(() => {
    const colors = ['#FF5E5B', '#1CC8F2', '#F5A623', '#10B981', '#F8FAFC'];
    return Array.from({ length: 28 }).map((_, i) => ({
      left: `${(i * 3.7 + (i % 5) * 2.1) % 100}%`,
      delay: `${(i % 9) * 0.14}s`,
      duration: `${2.2 + (i % 6) * 0.35}s`,
      color: colors[i % colors.length],
      width: 6 + (i % 4) * 2,
      height: 10 + (i % 3) * 3,
    }));
  }, []);

  const triggerShake = useCallback(() => {
    setShakeKey((k) => k + 1);
  }, []);

  const handleInvalidWallWithShake = useCallback(
    (msg: string) => {
      triggerShake();
      onInvalidWall(msg);
    },
    [onInvalidWall, triggerShake]
  );

  // Reset barrier selection automatically when turn passes
  useEffect(() => {
    if (!isMyTurn) {
      setWallMode(null);
      setDragWall(null);
      dragStartRef.current = null;
      setPreviewWarning(null);
    }
  }, [isMyTurn, game.activeSeat]);

  // Global pointer drag tracking for drag-and-drop barrier placement
  useEffect(() => {
    if (!dragStartRef.current && !dragWall) return;

    const onMoveGlobal = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      setDragWall((prev) => {
        const active = (prev?.active ?? false) || dist >= 8;
        return {
          orientation: prev?.orientation ?? start.orientation,
          clientX: e.clientX,
          clientY: e.clientY,
          active,
        };
      });
    };

    const onUpGlobal = (e: PointerEvent) => {
      const start = dragStartRef.current;
      const curr = dragWallRef.current;
      dragStartRef.current = null;
      dragWallRef.current = null;
      setDragWall(null);
      if (!start) return;

      const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      const usedOrientation = curr?.orientation ?? start.orientation;
      const wasDrag = (curr?.active ?? false) || dist >= 8;

      if (!wasDrag) {
        // Short tap/click toggles click-to-place mode
        setWallMode((prev) => (prev === usedOrientation ? null : usedOrientation));
        return;
      }

      // Dropped after dragging — snap to nearest groove on board
      const hit = getNearestWallAnchorFromClient(
        boardSvgRef.current,
        boardSize,
        e.clientX,
        e.clientY
      );
      if (hit) {
        const validation = validateWallPlacement(
          hit.r,
          hit.c,
          usedOrientation,
          game.activeSeat,
          game.players,
          game.walls,
          true,
          boardSize
        );
        if (validation.valid) {
          onPlaceWall(hit.r, hit.c, usedOrientation);
          setWallMode(null);
          setPreviewWarning(null);
        } else {
          handleInvalidWallWithShake(validation.message);
        }
      }
    };

    window.addEventListener('pointermove', onMoveGlobal);
    window.addEventListener('pointerup', onUpGlobal);
    window.addEventListener('pointercancel', onUpGlobal);
    return () => {
      window.removeEventListener('pointermove', onMoveGlobal);
      window.removeEventListener('pointerup', onUpGlobal);
      window.removeEventListener('pointercancel', onUpGlobal);
    };
  }, [dragWall !== null, boardSize, game.activeSeat, game.players, game.walls, onPlaceWall, handleInvalidWallWithShake]);

  // Keyboard shortcuts (works both in tap mode AND mid-drag!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!isMyTurn || !me) return;

      const key = e.key.toLowerCase();
      if (key === 'escape') {
        setWallMode(null);
        setDragWall(null);
        dragStartRef.current = null;
      } else if (key === 'h' && me.wallsLeft > 0) {
        if (dragWall?.active) {
          setDragWall((prev) => (prev ? { ...prev, orientation: 'h' } : null));
        } else {
          setWallMode((prev) => (prev === 'h' ? null : 'h'));
        }
      } else if (key === 'v' && me.wallsLeft > 0) {
        if (dragWall?.active) {
          setDragWall((prev) => (prev ? { ...prev, orientation: 'v' } : null));
        } else {
          setWallMode((prev) => (prev === 'v' ? null : 'v'));
        }
      } else if ((key === 'r' || key === ' ') && me.wallsLeft > 0) {
        if (dragWall?.active) {
          e.preventDefault();
          setDragWall((prev) =>
            prev ? { ...prev, orientation: prev.orientation === 'h' ? 'v' : 'h' } : null
          );
        } else if (wallMode) {
          e.preventDefault();
          setWallMode((prev) => (prev === 'h' ? 'v' : 'h'));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMyTurn, me, dragWall, wallMode]);

  useEffect(() => {
    if (chatOpen) {
      setUnreadCount(0);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else if (chat.length > lastChatLenRef.current) {
      setUnreadCount((c) => c + (chat.length - lastChatLenRef.current));
    }
    lastChatLenRef.current = chat.length;
  }, [chat.length, chatOpen]);

  const startDragWall = (orientation: WallOrientation, e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isMyTurn || !me || me.wallsLeft <= 0) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    dragStartRef.current = { x: e.clientX, y: e.clientY, orientation };
    setDragWall({
      orientation,
      clientX: e.clientX,
      clientY: e.clientY,
      active: false,
    });
  };

  const toggleWallMode = (orientation: WallOrientation) => {
    if (!isMyTurn || !me || me.wallsLeft <= 0) return;
    setWallMode((prev) => (prev === orientation ? null : orientation));
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(game.roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      // ignore
    }
  };

  const submitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatInput('');
  };

  const isOneVOne = game.mode === '1v1';
  const opponentIn1v1 = isOneVOne
    ? game.players.find((p) => p.seatIndex !== (mySeat ?? 0)) ?? game.players[1]
    : null;
  const selfIn1v1 = isOneVOne
    ? game.players.find((p) => p.seatIndex === (mySeat ?? 0)) ?? game.players[0]
    : null;

  const winnerPlayer =
    game.winnerSeat !== null ? game.players.find((p) => p.seatIndex === game.winnerSeat) : null;
  const didIWin =
    game.phase === 'finished' &&
    me !== null &&
    (game.mode === 'teams' ? me.team === game.winnerTeam : me.seatIndex === game.winnerSeat);

  // Check if cursor is over the board while dragging
  const isDragOverBoard =
    Boolean(dragWall?.active) &&
    Boolean(
      dragWall &&
        getNearestWallAnchorFromClient(boardSvgRef.current, boardSize, dragWall.clientX, dragWall.clientY)
    );

  const seriesTarget = game.seriesTarget ?? 1;
  const isBestOfThree = seriesTarget > 1;
  const roundNumber = game.roundNumber ?? 1;
  const seriesWins = game.seriesWins ?? {};
  const getSeriesWins = (p: (typeof game.players)[number]) =>
    seriesWins[game.mode === 'teams' && p.team ? p.team : p.id] ?? 0;

  return (
    <div
      className="min-h-screen h-[100dvh] flex flex-col overflow-hidden transition-colors duration-300"
      style={theme.canvasStyle}
    >
      {/* Slim Top Match Bar */}
      <header className="w-full max-w-7xl mx-auto px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <NeverfearLogo size="sm" />
          <div className="hidden sm:flex items-center gap-2 text-xs text-[#8E96A8] border-l border-white/10 pl-4 whitespace-nowrap">
            <span>{MODE_INFO[game.mode].shortLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{boardSize}×{boardSize}</span>
            {isBestOfThree && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-[#FDE047] font-semibold">
                  Round {roundNumber} (Bo3)
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Turn {game.turnNumber}</span>
            {isOnline && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1 font-mono text-[#CBD2DF] hover:text-white cursor-pointer"
                  title="Copy room code"
                >
                  {game.roomCode}
                  {copiedCode ? (
                    <Check className="w-3 h-3 text-[#10B981]" />
                  ) : (
                    <Copy className="w-3 h-3 text-[#7E879B]" />
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div
            className="hidden sm:flex items-center rounded-xl overflow-hidden bg-[#1A1D25] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]"
            role="group"
            aria-label="Board zoom controls"
          >
            <button
              type="button"
              onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
              disabled={zoomIdx === 0}
              title="Zoom out"
              aria-label="Zoom out"
              className="w-8 h-9 flex items-center justify-center text-[#9BA3B4] hover:text-white hover:bg-[#242834] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoomIdx(0)}
              title="Reset zoom to 100%"
              className="px-1.5 h-9 text-[11px] font-mono font-semibold text-[#CBD2DF] hover:text-white tabular-nums cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoomIdx((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1))}
              disabled={zoomIdx === ZOOM_LEVELS.length - 1}
              title="Zoom in"
              aria-label="Zoom in"
              className="w-8 h-9 flex items-center justify-center text-[#9BA3B4] hover:text-white hover:bg-[#242834] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onCycleTheme}
            title={`Theme: ${theme.label} (click to switch)`}
            aria-label={`Switch board theme (current: ${theme.label})`}
            className="w-9 h-9 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-[#9BA3B4] flex items-center justify-center gap-1 transition-colors cursor-pointer relative"
          >
            <Palette className="w-4 h-4" />
            <span
              className="absolute bottom-1 right-1 w-2 h-2 rounded-full ring-1 ring-[#1A1D25]"
              style={{ backgroundColor: theme.swatch }}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => setShowPathHint((s) => !s)}
            title="Toggle shortest path guide"
            aria-label="Toggle shortest path guide"
            aria-pressed={showPathHint}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              showPathHint
                ? 'bg-[#1CC8F2]/20 text-[#4CD6F6]'
                : 'bg-[#1A1D25] hover:bg-[#242834] text-[#9BA3B4]'
            }`}
          >
            <Route className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenHowToPlay}
            title="How to play"
            aria-label="How to play"
            className="w-9 h-9 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-[#9BA3B4] flex items-center justify-center transition-colors cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute sound' : 'Mute sound'}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="w-9 h-9 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-[#9BA3B4] flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {isOnline && (
            <button
              type="button"
              onClick={() => setChatOpen((o) => !o)}
              title="Toggle chat"
              aria-label="Toggle chat"
              className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                chatOpen
                  ? 'bg-[#FF5E5B]/20 text-[#FF7875]'
                  : 'bg-[#1A1D25] hover:bg-[#242834] text-[#9BA3B4]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#FF5E5B] text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => (game.phase === 'playing' ? setConfirmExit(true) : onExit())}
            className="ml-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1A1D25] hover:bg-[#2A2226] text-xs font-semibold text-[#CBD2DF] hover:text-[#FF9A98] transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Main Centered Play Area */}
      <main className="flex-1 min-h-0 w-full max-w-7xl mx-auto px-4 pb-3 flex flex-col items-center justify-center gap-2">
        {/* Live status strip */}
        <div className="h-5 flex items-center justify-center shrink-0">
          {previewWarning ? (
            <p className="text-xs font-semibold text-[#FF7875] tracking-tight">{previewWarning}</p>
          ) : dragWall?.active ? (
            <p className="text-xs font-medium text-[#F8FAFC]">
              Drop onto any groove · Press <span className="font-mono text-[#9BA3B4]">R</span> or{' '}
              <span className="font-mono text-[#9BA3B4]">Space</span> to rotate
            </p>
          ) : wallMode && isMyTurn ? (
            <p className="text-xs font-medium text-[#E2E6EE]">
              Click between tiles to place{' '}
              <span className="font-semibold text-white">
                {wallMode === 'h' ? 'horizontal (—)' : 'vertical (|)'}
              </span>{' '}
              · <span className="font-mono text-[#9BA3B4]">Esc</span> to move
            </p>
          ) : (
            <p className="text-xs text-[#8E96A8]">
              {game.phase === 'finished' ? (
                <span className="text-[#FDE047] font-semibold">Match Complete</span>
              ) : isMyTurn ? (
                <span className="font-semibold" style={{ color: activePlayer.color }}>
                  Your turn — click a dot or drag a barrier line onto the board
                </span>
              ) : (
                <span>
                  Waiting for{' '}
                  <span className="font-semibold" style={{ color: activePlayer.color }}>
                    {activePlayer.name}
                  </span>
                </span>
              )}
            </p>
          )}
        </div>

        {/* 1v1 Iconic Vertical Stack */}
        {isOneVOne && opponentIn1v1 && selfIn1v1 ? (
          <div className="w-full max-w-[min(96vw,calc(100dvh-225px),620px)] flex flex-col gap-2">
            <PlayerHudBar
              player={opponentIn1v1}
              mode={game.mode}
              boardSize={boardSize}
              walls={game.walls}
              isActive={game.phase === 'playing' && game.activeSeat === opponentIn1v1.seatIndex}
              isYou={false}
              showControls={false}
              wallMode={null}
              turnDeadline={game.turnDeadline}
              turnTimerSec={game.turnTimerSec}
              seriesWinsCount={getSeriesWins(opponentIn1v1)}
              seriesTarget={seriesTarget}
              hudBg={theme.hudBg}
              wallsEach={game.wallsEach}
            />

            <div
              className={
                zoom > 1
                  ? 'w-full overflow-auto max-h-[calc(100dvh-260px)] rounded-[22px]'
                  : 'w-full'
              }
            >
              <div style={zoom > 1 ? { width: `${zoom * 100}%` } : undefined}>
                <Board
                  game={game}
                  mySeat={mySeat}
                  isMyTurn={isMyTurn}
                  wallMode={wallMode}
                  dragWall={dragWall}
                  showPathHint={showPathHint}
                  shakeKey={shakeKey}
                  theme={theme}
                  boardRef={boardSvgRef}
                  onMove={(to) => {
                    setWallMode(null);
                    onMove(to);
                  }}
                  onPlaceWall={(r, c, o) => {
                    onPlaceWall(r, c, o);
                    setWallMode(null);
                    setPreviewWarning(null);
                  }}
                  onInvalidWall={handleInvalidWallWithShake}
                  onWallPreviewChange={setPreviewWarning}
                />
              </div>
            </div>

            <PlayerHudBar
              player={selfIn1v1}
              mode={game.mode}
              boardSize={boardSize}
              walls={game.walls}
              isActive={game.phase === 'playing' && game.activeSeat === selfIn1v1.seatIndex}
              isYou={mySeat === selfIn1v1.seatIndex}
              showControls={mySeat === selfIn1v1.seatIndex}
              wallMode={wallMode}
              onToggleWallMode={toggleWallMode}
              onStartDragWall={startDragWall}
              turnDeadline={game.turnDeadline}
              turnTimerSec={game.turnTimerSec}
              seriesWinsCount={getSeriesWins(selfIn1v1)}
              seriesTarget={seriesTarget}
              hudBg={theme.hudBg}
              wallsEach={game.wallsEach}
            />

            {/* Compact pinch-free zoom bar on small screens */}
            <div className="flex sm:hidden items-center justify-center gap-2 pt-0.5">
              {isBestOfThree && (
                <span className="text-[11px] font-semibold text-[#FDE047] mr-1 tabular-nums">
                  Rd {roundNumber} Bo3
                </span>
              )}
              <button
                type="button"
                onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
                disabled={zoomIdx === 0}
                aria-label="Zoom out"
                className="w-8 h-7 rounded-lg bg-[#1A1D25] text-[#CBD2DF] disabled:opacity-35 flex items-center justify-center cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoomIdx(0)}
                className="px-2 h-7 rounded-lg bg-[#1A1D25] text-[11px] font-mono font-semibold text-[#CBD2DF] tabular-nums cursor-pointer"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoomIdx((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1))}
                disabled={zoomIdx === ZOOM_LEVELS.length - 1}
                aria-label="Zoom in"
                className="w-8 h-7 rounded-lg bg-[#1A1D25] text-[#CBD2DF] disabled:opacity-35 flex items-center justify-center cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          /* Spacious 4-Player 11×11 Balanced Arena */
          <div className="w-full flex-1 min-h-0 flex flex-col lg:flex-row items-center justify-center gap-2.5 lg:gap-5">
            <div className="w-full lg:w-[250px] grid grid-cols-2 lg:grid-cols-1 gap-2 shrink-0">
              {game.players.slice(0, 2).map((p) => (
                <PlayerHudBar
                  key={p.id}
                  player={p}
                  mode={game.mode}
                  boardSize={boardSize}
                  walls={game.walls}
                  isActive={game.phase === 'playing' && game.activeSeat === p.seatIndex}
                  isYou={p.seatIndex === mySeat}
                  showControls={false}
                  wallMode={null}
                  turnDeadline={game.turnDeadline}
                  turnTimerSec={game.turnTimerSec}
                  seriesWinsCount={getSeriesWins(p)}
                  seriesTarget={seriesTarget}
                  hudBg={theme.hudBg}
                  wallsEach={game.wallsEach}
                  compact
                />
              ))}
            </div>

            <div className="w-full max-w-[min(96vw,calc(100dvh-245px),660px)] flex flex-col gap-2 shrink-0">
              <div
                className={
                  zoom > 1
                    ? 'w-full overflow-auto max-h-[calc(100dvh-295px)] rounded-[22px]'
                    : 'w-full'
                }
              >
                <div style={zoom > 1 ? { width: `${zoom * 100}%` } : undefined}>
                  <Board
                    game={game}
                    mySeat={mySeat}
                    isMyTurn={isMyTurn}
                    wallMode={wallMode}
                    dragWall={dragWall}
                    showPathHint={showPathHint}
                    shakeKey={shakeKey}
                    theme={theme}
                    boardRef={boardSvgRef}
                    onMove={(to) => {
                      setWallMode(null);
                      onMove(to);
                    }}
                    onPlaceWall={(r, c, o) => {
                      onPlaceWall(r, c, o);
                      setWallMode(null);
                      setPreviewWarning(null);
                    }}
                    onInvalidWall={handleInvalidWallWithShake}
                    onWallPreviewChange={setPreviewWarning}
                  />
                </div>
              </div>

              {/* Compact Drag-and-Drop Barrier Action Dock */}
              {me && (
                <div
                  className="flex items-center justify-between gap-2 sm:gap-3 rounded-2xl px-3 sm:px-4 py-2 shadow-[0_0_0_1px_rgba(255,255,255,0.07)]"
                  style={{ backgroundColor: theme.hudBg }}
                >
                  <div className="flex items-center gap-2 text-xs text-[#9BA3B4] min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: me.color }}
                    />
                    <span className="truncate font-medium text-[#E2E6EE]">
                      {dragWall?.active ? 'Drop on Groove' : wallMode ? 'Barrier Mode' : 'Move or Drag'}
                    </span>
                    <span className="hidden sm:inline text-[#6E768A] tabular-nums">
                      · {me.wallsLeft} left
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    <div className="flex sm:hidden items-center gap-1 mr-0.5">
                      <button
                        type="button"
                        onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
                        disabled={zoomIdx === 0}
                        aria-label="Zoom out"
                        className="w-7 h-8 rounded-lg bg-[#232631] text-[#CBD2DF] disabled:opacity-35 flex items-center justify-center cursor-pointer"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      {zoomIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => setZoomIdx(0)}
                          title="Reset zoom"
                          className="px-1.5 h-8 rounded-lg bg-[#232631] text-[10px] font-mono font-semibold text-[#CBD2DF] tabular-nums cursor-pointer"
                        >
                          {Math.round(zoom * 100)}%
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setZoomIdx((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1))}
                        disabled={zoomIdx === ZOOM_LEVELS.length - 1}
                        aria-label="Zoom in"
                        className="w-7 h-8 rounded-lg bg-[#232631] text-[#CBD2DF] disabled:opacity-35 flex items-center justify-center cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setWallMode(null)}
                      disabled={!isMyTurn}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                        !isMyTurn
                          ? 'bg-[#232631] text-[#5C6475] cursor-not-allowed'
                          : wallMode === null
                            ? 'bg-[#2F3444] text-white cursor-pointer'
                            : 'bg-[#232631] text-[#9BA3B4] hover:text-white cursor-pointer'
                      }`}
                    >
                      Move
                    </button>

                    <button
                      type="button"
                      onPointerDown={(e) => startDragWall('h', e)}
                      disabled={!isMyTurn || me.wallsLeft <= 0}
                      title="Drag onto board or click for horizontal barrier (H)"
                      aria-label="Drag or click horizontal barrier"
                      aria-pressed={wallMode === 'h'}
                      className={`relative w-12 h-9 rounded-xl flex items-center justify-center touch-none select-none transition-all ${
                        !isMyTurn || me.wallsLeft <= 0
                          ? 'bg-[#232631] opacity-40 cursor-not-allowed'
                          : wallMode === 'h'
                            ? 'bg-[#F8FAFC] shadow-[0_4px_14px_-2px_rgba(255,255,255,0.5)] cursor-grab active:cursor-grabbing'
                            : 'bg-[#232631] hover:bg-[#313646] cursor-grab active:cursor-grabbing'
                      }`}
                    >
                      <span
                        className="block w-5 h-[4.5px] rounded-full"
                        style={{ backgroundColor: wallMode === 'h' ? '#14161D' : me.color }}
                      />
                      {isMyTurn && me.wallsLeft > 0 && (
                        <GripHorizontal className="w-2.5 h-2.5 absolute bottom-0.5 text-white/25 pointer-events-none" />
                      )}
                    </button>

                    <button
                      type="button"
                      onPointerDown={(e) => startDragWall('v', e)}
                      disabled={!isMyTurn || me.wallsLeft <= 0}
                      title="Drag onto board or click for vertical barrier (V)"
                      aria-label="Drag or click vertical barrier"
                      aria-pressed={wallMode === 'v'}
                      className={`relative w-12 h-9 rounded-xl flex items-center justify-center touch-none select-none transition-all ${
                        !isMyTurn || me.wallsLeft <= 0
                          ? 'bg-[#232631] opacity-40 cursor-not-allowed'
                          : wallMode === 'v'
                            ? 'bg-[#F8FAFC] shadow-[0_4px_14px_-2px_rgba(255,255,255,0.5)] cursor-grab active:cursor-grabbing'
                            : 'bg-[#232631] hover:bg-[#313646] cursor-grab active:cursor-grabbing'
                      }`}
                    >
                      <span
                        className="block w-[4.5px] h-5 rounded-full"
                        style={{ backgroundColor: wallMode === 'v' ? '#14161D' : me.color }}
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="w-full lg:w-[250px] grid grid-cols-2 lg:grid-cols-1 gap-2 shrink-0">
              {game.players.slice(2, 4).map((p) => (
                <PlayerHudBar
                  key={p.id}
                  player={p}
                  mode={game.mode}
                  boardSize={boardSize}
                  walls={game.walls}
                  isActive={game.phase === 'playing' && game.activeSeat === p.seatIndex}
                  isYou={p.seatIndex === mySeat}
                  showControls={false}
                  wallMode={null}
                  turnDeadline={game.turnDeadline}
                  turnTimerSec={game.turnTimerSec}
                  seriesWinsCount={getSeriesWins(p)}
                  seriesTarget={seriesTarget}
                  hudBg={theme.hudBg}
                  wallsEach={game.wallsEach}
                  compact
                />
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Floating barrier rod following pointer when dragging outside snapped grooves */}
      {dragWall?.active && !isDragOverBoard && (
        <div
          className="fixed z-50 pointer-events-none"
          style={{
            left: dragWall.clientX,
            top: dragWall.clientY,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <div
            className="rounded-full bg-[#F8FAFC] shadow-[0_12px_28px_-4px_rgba(0,0,0,0.85),0_0_16px_rgba(255,255,255,0.35)]"
            style={
              dragWall.orientation === 'h'
                ? { width: 76, height: 10 }
                : { width: 10, height: 76 }
            }
          />
        </div>
      )}

      {/* Collapsible Online Match Chat Drawer */}
      {isOnline && chatOpen && (
        <div className="fixed bottom-4 right-4 z-40 w-[min(92vw,340px)] h-[380px] rounded-2xl bg-[#181B23] shadow-[0_24px_60px_-16px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.1)] flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#F1F3F7]">Match Chat</span>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 text-[#9BA3B4] flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-3.5 py-2.5 space-y-2">
            {chat.length === 0 ? (
              <p className="text-xs text-[#6E768A] text-center py-6">No messages yet.</p>
            ) : (
              chat.map((m) => (
                <div key={m.id} className="text-xs leading-relaxed">
                  {m.isSystem ? (
                    <p className="text-[#7E879B] italic">{m.text}</p>
                  ) : (
                    <p>
                      <span className="font-semibold mr-1.5" style={{ color: m.color }}>
                        {m.senderName}:
                      </span>
                      <span className="text-[#D8DDE8] break-words">{m.text}</span>
                    </p>
                  )}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>
          <form onSubmit={submitChat} className="p-2.5 border-t border-white/8 flex items-center gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={220}
              placeholder="Send a message..."
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#111318] text-xs text-[#F1F3F7] placeholder:text-[#636B7E] focus:outline-none focus:ring-1 focus:ring-[#FF5E5B]/70"
            />
            <button
              type="submit"
              aria-label="Send message"
              className="w-8 h-8 rounded-xl bg-[#262A36] hover:bg-[#313646] text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Exit / Resign Confirmation Modal */}
      {confirmExit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmExit(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#181B23] p-6 shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.09)] space-y-4"
          >
            <h3 className="text-lg font-bold text-[#F8FAFC]">Leave Match?</h3>
            <p className="text-xs text-[#9BA3B4] leading-relaxed">
              {isOnline
                ? 'If you leave during an active online match, a bot will take over your seat so your friends can finish playing.'
                : 'Your current match progress against the bots will be discarded.'}
            </p>
            <div className="flex flex-col gap-2 pt-1">
              {game.phase === 'playing' && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmExit(false);
                    onResign();
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#242834] hover:bg-[#2F3444] text-sm font-semibold text-[#F1F3F7] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Flag className="w-4 h-4 text-[#F5A623]" />
                  Resign Match
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setConfirmExit(false);
                  onExit();
                }}
                className="w-full py-2.5 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] text-sm font-semibold text-white cursor-pointer"
              >
                Leave to Home
              </button>
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="w-full py-2 rounded-xl text-xs font-medium text-[#8E96A8] hover:text-white cursor-pointer"
              >
                Keep Playing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory Overlay with Confetti */}
      {game.phase === 'finished' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm overflow-hidden"
          role="dialog"
          aria-modal="true"
        >
          {/* Confetti celebration */}
          <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
            {confetti.map((piece, idx) => (
              <span
                key={idx}
                className="absolute top-0 rounded-[2px] animate-confetti"
                style={{
                  left: piece.left,
                  width: piece.width,
                  height: piece.height,
                  backgroundColor: piece.color,
                  animationDelay: piece.delay,
                  animationDuration: piece.duration,
                }}
              />
            ))}
          </div>

          <div className="relative w-full max-w-md rounded-3xl bg-[#181B23] p-7 text-center shadow-[0_32px_80px_-20px_rgba(0,0,0,0.95),0_0_0_1px_rgba(255,255,255,0.1)]">
            <div
              className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center"
              style={{
                backgroundColor: game.winnerTeam
                  ? TEAM_META[game.winnerTeam].softBg
                  : `${winnerPlayer?.color ?? '#F5A623'}22`,
                boxShadow: `0 0 0 1.5px ${
                  game.winnerTeam ? TEAM_META[game.winnerTeam].hex : winnerPlayer?.color ?? '#F5A623'
                }66`,
              }}
            >
              <Trophy
                className="w-8 h-8"
                style={{
                  color: game.winnerTeam
                    ? TEAM_META[game.winnerTeam].hex
                    : winnerPlayer?.color ?? '#F5A623',
                }}
              />
            </div>

            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#8E96A8] mb-1">
              {isBestOfThree
                ? game.seriesComplete
                  ? 'Series Champion · Best of 3'
                  : `Round ${roundNumber} Complete · Best of 3`
                : 'Neverfear Studios'}
            </p>
            <h2 className="text-3xl font-extrabold text-[#F8FAFC] mb-1.5 flex items-center justify-center gap-2">
              {game.winnerTeam && (
                <TeamBadgeIcon
                  team={game.winnerTeam}
                  color={TEAM_META[game.winnerTeam].hex}
                  size={22}
                />
              )}
              {game.winnerTeam
                ? `${TEAM_META[game.winnerTeam].name} Wins`
                : `${winnerPlayer?.name ?? 'Winner'} Wins`}
            </h2>
            <p className="text-sm text-[#A5AEBF] mb-6">
              {game.winReason === 'resign'
                ? 'Round decided by resignation.'
                : didIWin
                  ? isBestOfThree && !game.seriesComplete
                    ? 'Point scored! First to 2 round wins takes the series.'
                    : 'Brilliant routing — you crossed to the opposite edge first.'
                  : `${winnerPlayer?.name ?? 'Opponent'} reached their goal edge in ${game.turnNumber} turns.`}
            </p>

            <div className="rounded-2xl bg-[#12141A] divide-y divide-white/6 mb-6 text-left overflow-hidden">
              {game.players.map((p) => {
                const wins = getSeriesWins(p);
                return (
                  <div key={p.id} className="px-4 py-2.5 flex items-center justify-between text-xs tabular-nums">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                      <span className="font-semibold text-[#F1F3F7] truncate">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-2.5 text-[#8E96A8] shrink-0">
                      {isBestOfThree && (
                        <>
                          <span className="font-semibold text-[#FDE047]">
                            {wins}/{seriesTarget}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{p.movesCount} moves</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.wallsPlaced} walls</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {!isOnline || isHost ? (
                isBestOfThree && !game.seriesComplete ? (
                  <button
                    type="button"
                    onClick={onNextRound}
                    className="flex-1 py-3 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    Next Round ({roundNumber + 1})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onRestart}
                    className="flex-1 py-3 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    {isBestOfThree ? 'New Series' : 'Play Again'}
                  </button>
                )
              ) : (
                <div className="flex-1 py-3 rounded-xl bg-[#222632] text-xs font-medium text-[#9BA3B4] flex items-center justify-center">
                  {isBestOfThree && !game.seriesComplete
                    ? 'Waiting for host to start next round...'
                    : 'Waiting for host rematch...'}
                </div>
              )}

              {isOnline && isHost && (
                <button
                  type="button"
                  onClick={onBackToLobby}
                  className="flex-1 py-3 rounded-xl bg-[#222632] hover:bg-[#2C3140] text-[#F1F3F7] text-sm font-semibold transition-colors cursor-pointer"
                >
                  Lobby
                </button>
              )}

              <button
                type="button"
                onClick={onExit}
                className="py-3 px-4 rounded-xl bg-[#1F222C] hover:bg-[#292D3A] text-[#CBD2DF] text-sm font-medium transition-colors cursor-pointer"
              >
                Home
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
