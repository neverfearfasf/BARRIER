import React, { useEffect, useState } from 'react';
import { Bot, GripHorizontal, WifiOff } from 'lucide-react';
import {
  GameMode,
  getBoardSize,
  getShortestPathDistance,
  MODE_INFO,
  PlayerState,
  Wall,
  WallOrientation,
} from '../../shared/gameEngine';
import { TeamBadgeIcon } from './BrandMark';

interface PlayerHudBarProps {
  player: PlayerState;
  mode: GameMode;
  boardSize?: number;
  walls: Wall[];
  isActive: boolean;
  isYou: boolean;
  showControls: boolean;
  wallMode: WallOrientation | null;
  onToggleWallMode?: (orientation: WallOrientation) => void;
  onStartDragWall?: (orientation: WallOrientation, e: React.PointerEvent<HTMLButtonElement>) => void;
  turnDeadline: number | null;
  turnTimerSec: number;
  compact?: boolean;
  seriesWinsCount?: number;
  seriesTarget?: number;
  hudBg?: string;
  wallsEach?: number;
}

export function PlayerHudBar({
  player,
  mode,
  boardSize,
  walls,
  isActive,
  isYou,
  showControls,
  wallMode,
  onToggleWallMode,
  onStartDragWall,
  turnDeadline,
  turnTimerSec,
  compact = false,
  seriesWinsCount = 0,
  seriesTarget = 1,
  hudBg = '#1A1D25',
  wallsEach,
}: PlayerHudBarProps) {
  const maxWalls = Math.max(wallsEach ?? MODE_INFO[mode].wallsEach, player.wallsLeft);
  const resolvedBoardSize = boardSize ?? getBoardSize(mode);
  const dist = getShortestPathDistance(player.pos, player.goalEdge, walls, resolvedBoardSize);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  useEffect(() => {
    if (!isActive || !turnDeadline || turnTimerSec <= 0) {
      setRemainingSec(null);
      return;
    }
    const update = () => {
      const left = Math.max(0, Math.ceil((turnDeadline - Date.now()) / 1000));
      setRemainingSec(left);
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [isActive, turnDeadline, turnTimerSec]);

  const timerPct =
    remainingSec !== null && turnTimerSec > 0
      ? Math.max(0, Math.min(100, (remainingSec / turnTimerSec) * 100))
      : 0;

  return (
    <div
      className={`relative overflow-hidden rounded-2xl transition-all duration-200 ${
        compact ? 'px-3 py-2.5' : 'px-4 py-3'
      }`}
      style={{
        backgroundColor: hudBg,
        boxShadow: isActive
          ? `0 0 0 1.5px ${player.color}, 0 14px 30px -12px ${player.color}66`
          : '0 0 0 1px rgba(255,255,255,0.07), 0 8px 20px -12px rgba(0,0,0,0.65)',
      }}
    >
      {isActive && remainingSec !== null && (
        <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-white/5">
          <div
            className="h-full transition-all duration-200"
            style={{
              width: `${timerPct}%`,
              backgroundColor: remainingSec <= 7 ? '#FF4D4F' : player.color,
            }}
          />
        </div>
      )}

      <div className={`flex items-center justify-between ${compact ? 'gap-2' : 'gap-4'}`}>
        {/* Left: Pawn dot + Player Identity */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`relative rounded-full shrink-0 flex items-center justify-center shadow-inner transition-transform duration-200 ${
              compact ? 'w-6 h-6' : 'w-7 h-7'
            } ${isActive ? 'scale-105' : ''}`}
            style={{
              backgroundColor: player.color,
              boxShadow: isActive ? `0 0 16px ${player.color}99` : undefined,
            }}
          >
            <div className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} rounded-full bg-white/25`} />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`font-semibold text-[#F1F3F7] truncate ${compact ? 'text-xs' : 'text-sm'}`}>
                {player.name}
              </span>
              {isYou && (
                <span className="text-[11px] font-medium text-[#9BA3B4] shrink-0">
                  (You)
                </span>
              )}
              {player.isBot && <Bot className="w-3.5 h-3.5 text-[#8A92A6] shrink-0" aria-label="AI Bot" />}
              {!player.connected && !player.isBot && (
                <WifiOff className="w-3.5 h-3.5 text-[#F5A623] shrink-0" aria-label="Disconnected" />
              )}
              {player.team && <TeamBadgeIcon team={player.team} color={player.color} size={13} />}
              {seriesTarget > 1 && (
                <span
                  className="inline-flex items-center gap-0.5 ml-0.5 shrink-0"
                  title={`${seriesWinsCount} of ${seriesTarget} round wins`}
                >
                  {Array.from({ length: seriesTarget }).map((_, i) => (
                    <span
                      key={i}
                      className="w-2 h-2 rounded-full"
                      style={{
                        backgroundColor: i < seriesWinsCount ? '#FDE047' : 'rgba(255,255,255,0.16)',
                      }}
                    />
                  ))}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-[#8E96A8] tabular-nums whitespace-nowrap">
              <span>{player.goalArrow} {player.goalLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{dist === Infinity ? 'Blocked' : `${dist} left`}</span>
              {isActive && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold" style={{ color: player.color }}>
                    {remainingSec !== null ? `${remainingSec}s` : isYou ? 'Your turn' : 'Turn'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Vertical wall tick bars + draggable shape toggles */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5" title={`${player.wallsLeft} barriers remaining`}>
            <div className="flex items-center gap-[2.5px]" aria-hidden="true">
              {Array.from({ length: maxWalls }).map((_, idx) => {
                const filled = idx < player.wallsLeft;
                return (
                  <span
                    key={idx}
                    className={`block rounded-full transition-all duration-200 ${
                      compact ? 'w-[3px] h-3.5' : 'w-[3.5px] h-5'
                    }`}
                    style={{
                      backgroundColor: filled ? player.color : 'rgba(255,255,255,0.12)',
                      opacity: filled ? 1 : 0.65,
                      transform: filled ? 'scaleY(1)' : 'scaleY(0.8)',
                    }}
                  />
                );
              })}
            </div>
            <span className={`font-mono font-bold tabular-nums text-[#F1F3F7] w-5 text-right ${compact ? 'text-xs' : 'text-base'}`}>
              {player.wallsLeft}
            </span>
          </div>

          {showControls && (onToggleWallMode || onStartDragWall) && (
            <div className="flex items-center gap-2 pl-2 border-l border-white/10">
              <button
                type="button"
                onPointerDown={(e) => {
                  if (!isActive || player.wallsLeft <= 0) return;
                  if (onStartDragWall) {
                    onStartDragWall('h', e);
                  }
                }}
                onClick={() => {
                  if (!onStartDragWall && onToggleWallMode) onToggleWallMode('h');
                }}
                disabled={!isActive || player.wallsLeft <= 0}
                title="Drag onto board or click to place horizontal barrier (H)"
                aria-label="Drag or click horizontal barrier"
                aria-pressed={wallMode === 'h'}
                className={`relative w-12 h-10 rounded-xl flex items-center justify-center touch-none select-none transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                  !isActive || player.wallsLeft <= 0
                    ? 'bg-[#252831] opacity-40 cursor-not-allowed'
                    : wallMode === 'h'
                      ? 'bg-[#F8FAFC] shadow-[0_6px_18px_-4px_rgba(255,255,255,0.5)] scale-[1.05] cursor-grab active:cursor-grabbing'
                      : 'bg-[#262933] hover:bg-[#333847] hover:scale-[1.04] cursor-grab active:cursor-grabbing'
                }`}
              >
                <span
                  className="block w-5 h-[4.5px] rounded-full transition-colors"
                  style={{ backgroundColor: wallMode === 'h' ? '#14161D' : player.color }}
                />
                {isActive && player.wallsLeft > 0 && (
                  <GripHorizontal className="w-2.5 h-2.5 absolute bottom-0.5 text-white/25 pointer-events-none" />
                )}
              </button>

              <button
                type="button"
                onPointerDown={(e) => {
                  if (!isActive || player.wallsLeft <= 0) return;
                  if (onStartDragWall) {
                    onStartDragWall('v', e);
                  }
                }}
                onClick={() => {
                  if (!onStartDragWall && onToggleWallMode) onToggleWallMode('v');
                }}
                disabled={!isActive || player.wallsLeft <= 0}
                title="Drag onto board or click to place vertical barrier (V)"
                aria-label="Drag or click vertical barrier"
                aria-pressed={wallMode === 'v'}
                className={`relative w-12 h-10 rounded-xl flex items-center justify-center touch-none select-none transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                  !isActive || player.wallsLeft <= 0
                    ? 'bg-[#252831] opacity-40 cursor-not-allowed'
                    : wallMode === 'v'
                      ? 'bg-[#F8FAFC] shadow-[0_6px_18px_-4px_rgba(255,255,255,0.5)] scale-[1.05] cursor-grab active:cursor-grabbing'
                      : 'bg-[#262933] hover:bg-[#333847] hover:scale-[1.04] cursor-grab active:cursor-grabbing'
                }`}
              >
                <span
                  className="block w-[4.5px] h-5 rounded-full transition-colors"
                  style={{ backgroundColor: wallMode === 'v' ? '#14161D' : player.color }}
                />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
