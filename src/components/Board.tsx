import React, { useMemo, useRef, useState } from 'react';
import {
  CellPos,
  GameSnapshot,
  getBoardSize,
  getLegalMoves,
  getMaxWallIndex,
  getShortestPathCells,
  validateWallPlacement,
  WallOrientation,
} from '../../shared/gameEngine';
import { BOARD_THEMES, BoardTheme } from '../lib/themes';

const VB_SIZE = 900;

export interface DragWallState {
  orientation: WallOrientation;
  clientX: number;
  clientY: number;
  active: boolean; // true once pointer moved past click threshold
}

interface BoardProps {
  game: GameSnapshot;
  mySeat: number | null;
  isMyTurn: boolean;
  wallMode: WallOrientation | null;
  dragWall: DragWallState | null;
  showPathHint: boolean;
  shakeKey: number;
  theme?: BoardTheme;
  boardRef?: React.RefObject<SVGSVGElement | null>;
  onMove: (to: CellPos) => void;
  onPlaceWall: (r: number, c: number, o: WallOrientation) => void;
  onInvalidWall?: (message: string) => void;
  onWallPreviewChange?: (message: string | null) => void;
}

export function getBoardGeometry(boardSize: number) {
  const padding = boardSize >= 11 ? 24 : 28;
  const gap = boardSize >= 11 ? 10 : 14;
  const inner = VB_SIZE - padding * 2;
  const cellSize = (inner - gap * (boardSize - 1)) / boardSize;
  const step = cellSize + gap;
  const rx = boardSize >= 11 ? 9 : 12;
  const wallStroke = boardSize >= 11 ? 9.5 : 11.5;
  const pawnRadius = cellSize * 0.32;

  const cellX = (c: number) => padding + c * step;
  const cellY = (r: number) => padding + r * step;
  const cellCenterX = (c: number) => cellX(c) + cellSize / 2;
  const cellCenterY = (r: number) => cellY(r) + cellSize / 2;
  const anchorX = (c: number) => padding + (c + 1) * cellSize + c * gap + gap / 2;
  const anchorY = (r: number) => padding + (r + 1) * cellSize + r * gap + gap / 2;

  return {
    padding,
    gap,
    inner,
    cellSize,
    step,
    rx,
    wallStroke,
    pawnRadius,
    cellX,
    cellY,
    cellCenterX,
    cellCenterY,
    anchorX,
    anchorY,
  };
}

export function getNearestWallAnchorFromClient(
  svg: SVGSVGElement | null,
  boardSize: number,
  clientX: number,
  clientY: number
): { r: number; c: number; inside: boolean } | null {
  if (!svg) return null;
  const rect = svg.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;

  // Allow slight forgiveness near the inner edges
  const margin = 18;
  const inside =
    clientX >= rect.left - margin &&
    clientX <= rect.right + margin &&
    clientY >= rect.top - margin &&
    clientY <= rect.bottom + margin;

  if (!inside) return null;

  const geom = getBoardGeometry(boardSize);
  const maxIdx = getMaxWallIndex(boardSize);
  const x = ((clientX - rect.left) / rect.width) * VB_SIZE;
  const y = ((clientY - rect.top) / rect.height) * VB_SIZE;

  let bestC = 0;
  let bestR = 0;
  let minDC = Infinity;
  let minDR = Infinity;

  for (let i = 0; i <= maxIdx; i++) {
    const dc = Math.abs(x - geom.anchorX(i));
    const dr = Math.abs(y - geom.anchorY(i));
    if (dc < minDC) {
      minDC = dc;
      bestC = i;
    }
    if (dr < minDR) {
      minDR = dr;
      bestR = i;
    }
  }
  return { r: bestR, c: bestC, inside: true };
}

export function Board({
  game,
  mySeat,
  isMyTurn,
  wallMode,
  dragWall,
  showPathHint,
  shakeKey,
  theme = BOARD_THEMES.obsidian,
  boardRef,
  onMove,
  onPlaceWall,
  onInvalidWall,
  onWallPreviewChange,
}: BoardProps) {
  const internalRef = useRef<SVGSVGElement | null>(null);
  const svgRef = boardRef ?? internalRef;
  const [hoverAnchor, setHoverAnchor] = useState<{ r: number; c: number } | null>(null);

  const boardSize = game.boardSize ?? getBoardSize(game.mode);
  const maxWallIdx = getMaxWallIndex(boardSize);
  const geom = useMemo(() => getBoardGeometry(boardSize), [boardSize]);

  const activePlayer = game.players.find((p) => p.seatIndex === game.activeSeat) ?? game.players[0];
  const viewerSeat = mySeat ?? game.activeSeat;
  const viewerPlayer = game.players.find((p) => p.seatIndex === viewerSeat);

  // Active orientation comes from either active drag OR click-to-place mode
  const effectiveOrientation: WallOrientation | null =
    dragWall && dragWall.active ? dragWall.orientation : wallMode;

  const legalMoves = useMemo(() => {
    if (game.phase !== 'playing' || !isMyTurn || effectiveOrientation !== null) return [];
    return getLegalMoves(game.activeSeat, game.players, game.walls, boardSize);
  }, [game.phase, game.activeSeat, game.players, game.walls, isMyTurn, effectiveOrientation, boardSize]);

  const legalKeySet = useMemo(() => new Set(legalMoves.map((m) => `${m.r},${m.c}`)), [legalMoves]);

  const pathHintCells = useMemo(() => {
    if (!showPathHint || game.phase !== 'playing' || !viewerPlayer) return [];
    return getShortestPathCells(viewerPlayer.pos, viewerPlayer.goalEdge, game.walls, boardSize);
  }, [showPathHint, game.phase, viewerPlayer, game.walls, boardSize]);

  // Compute live anchor while dragging across the board
  const dragAnchor = useMemo(() => {
    if (!dragWall || !dragWall.active || !isMyTurn || game.phase !== 'playing') return null;
    const hit = getNearestWallAnchorFromClient(svgRef.current, boardSize, dragWall.clientX, dragWall.clientY);
    return hit ? { r: hit.r, c: hit.c } : null;
  }, [dragWall, isMyTurn, game.phase, boardSize, svgRef]);

  const activePreviewAnchor = dragWall && dragWall.active ? dragAnchor : hoverAnchor;

  const wallPreview = useMemo(() => {
    if (!effectiveOrientation || !activePreviewAnchor || !isMyTurn || game.phase !== 'playing') return null;
    const validation = validateWallPlacement(
      activePreviewAnchor.r,
      activePreviewAnchor.c,
      effectiveOrientation,
      game.activeSeat,
      game.players,
      game.walls,
      true,
      boardSize
    );
    return {
      r: activePreviewAnchor.r,
      c: activePreviewAnchor.c,
      o: effectiveOrientation,
      validation,
    };
  }, [effectiveOrientation, activePreviewAnchor, isMyTurn, game.phase, game.activeSeat, game.players, game.walls, boardSize]);

  React.useEffect(() => {
    if (!onWallPreviewChange) return;
    if (wallPreview && !wallPreview.validation.valid) {
      onWallPreviewChange(wallPreview.validation.message);
    } else {
      onWallPreviewChange(null);
    }
  }, [wallPreview, onWallPreviewChange]);

  React.useEffect(() => {
    if (!wallMode) {
      setHoverAnchor(null);
    }
  }, [wallMode]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragWall?.active) return; // drag positioning is handled via global drag state
    if (!wallMode || !isMyTurn || game.phase !== 'playing') return;
    const hit = getNearestWallAnchorFromClient(svgRef.current, boardSize, e.clientX, e.clientY);
    if (hit && (!hoverAnchor || hoverAnchor.r !== hit.r || hoverAnchor.c !== hit.c)) {
      setHoverAnchor({ r: hit.r, c: hit.c });
    }
  };

  const handlePointerLeave = () => {
    if (!dragWall?.active) setHoverAnchor(null);
  };

  const handleBoardClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragWall?.active) return;
    if (!wallMode || !isMyTurn || game.phase !== 'playing') return;
    const hit = getNearestWallAnchorFromClient(svgRef.current, boardSize, e.clientX, e.clientY);
    if (!hit) return;

    const validation = validateWallPlacement(
      hit.r,
      hit.c,
      wallMode,
      game.activeSeat,
      game.players,
      game.walls,
      true,
      boardSize
    );
    if (validation.valid) {
      onPlaceWall(hit.r, hit.c, wallMode);
      setHoverAnchor(null);
    } else {
      setHoverAnchor({ r: hit.r, c: hit.c });
      onInvalidWall?.(validation.message);
    }
  };

  const getCellBaseFill = (r: number, c: number) => {
    if (game.mode === '1v1') {
      const south = game.players.find((p) => p.goalEdge === 'top');
      const north = game.players.find((p) => p.goalEdge === 'bottom');
      if (r === 0 && south) return south.goalTint;
      if (r === boardSize - 1 && north) return north.goalTint;
      return theme.tileA;
    }
    if (r === 0 && c > 0 && c < boardSize - 1) {
      const p = game.players.find((pl) => pl.goalEdge === 'top');
      if (p) return p.goalTint;
    }
    if (r === boardSize - 1 && c > 0 && c < boardSize - 1) {
      const p = game.players.find((pl) => pl.goalEdge === 'bottom');
      if (p) return p.goalTint;
    }
    if (c === 0 && r > 0 && r < boardSize - 1) {
      const p = game.players.find((pl) => pl.goalEdge === 'left');
      if (p) return p.goalTint;
    }
    if (c === boardSize - 1 && r > 0 && r < boardSize - 1) {
      const p = game.players.find((pl) => pl.goalEdge === 'right');
      if (p) return p.goalTint;
    }
    // Subtle checkerboard hint in center of 11x11 for enhanced spatial depth
    return (r + c) % 2 === 0 ? theme.tileA : theme.tileB;
  };

  const getWallLineCoords = (r: number, c: number, o: WallOrientation) => {
    const overhang = 2;
    if (o === 'h') {
      const x1 = geom.cellX(c) + overhang;
      const x2 = geom.cellX(c + 1) + geom.cellSize - overhang;
      const y = geom.anchorY(r);
      return { x1, y1: y, x2, y2: y };
    }
    const y1 = geom.cellY(r) + overhang;
    const y2 = geom.cellY(r + 1) + geom.cellSize - overhang;
    const x = geom.anchorX(c);
    return { x1: x, y1, x2: x, y2 };
  };

  const lastAction = game.lastAction;
  const lastWall = lastAction?.type === 'wall' ? lastAction.wall : null;
  const lastMove = lastAction?.type === 'move' ? lastAction : null;
  const lastMovePlayer = lastMove ? game.players.find((p) => p.seatIndex === lastMove.seatIndex) : null;

  return (
    <div
      key={shakeKey > 0 ? `board-shake-${shakeKey}` : 'board-static'}
      className={`relative w-full aspect-square select-none ${shakeKey > 0 ? 'animate-board-shake' : ''}`}
    >
      <div
        style={{ backgroundColor: theme.bezelBg }}
        className={`w-full h-full rounded-[22px] overflow-hidden transition-shadow duration-200 ${
          dragWall?.active
            ? 'shadow-[0_24px_65px_-16px_rgba(0,0,0,0.9),0_0_0_2px_rgba(248,250,252,0.34)]'
            : 'shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.08)]'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VB_SIZE} ${VB_SIZE}`}
          className={`w-full h-full block ${
            effectiveOrientation && isMyTurn ? 'touch-none cursor-crosshair' : 'touch-pan-x touch-pan-y cursor-default'
          }`}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onClick={handleBoardClick}
          role="application"
          aria-label={`Barrier ${boardSize} by ${boardSize} game board`}
        >
          <defs>
            <filter id="wall-shadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="3" stdDeviation="3.5" floodColor="#000000" floodOpacity="0.6" />
            </filter>
            <filter id="pawn-shadow" x="-40%" y="-40%" width="180%" height="180%">
              <feDropShadow dx="0" dy="5" stdDeviation="5" floodColor="#000000" floodOpacity="0.58" />
            </filter>
          </defs>

          {/* Outer goal edge indicator strips */}
          {game.players.map((p) => {
            if (p.goalEdge === 'top') {
              return (
                <rect
                  key={`edge-${p.seatIndex}`}
                  x={geom.padding + 6}
                  y={8}
                  width={geom.inner - 12}
                  height={6}
                  rx={3}
                  fill={p.color}
                  opacity={0.82}
                />
              );
            }
            if (p.goalEdge === 'bottom') {
              return (
                <rect
                  key={`edge-${p.seatIndex}`}
                  x={geom.padding + 6}
                  y={VB_SIZE - 14}
                  width={geom.inner - 12}
                  height={6}
                  rx={3}
                  fill={p.color}
                  opacity={0.82}
                />
              );
            }
            if (p.goalEdge === 'left') {
              return (
                <rect
                  key={`edge-${p.seatIndex}`}
                  x={8}
                  y={geom.padding + 6}
                  width={6}
                  height={geom.inner - 12}
                  rx={3}
                  fill={p.color}
                  opacity={0.82}
                />
              );
            }
            return (
              <rect
                key={`edge-${p.seatIndex}`}
                x={VB_SIZE - 14}
                y={geom.padding + 6}
                width={6}
                height={geom.inner - 12}
                rx={3}
                fill={p.color}
                opacity={0.82}
              />
            );
          })}

          {/* Dynamic N×N rounded tiles */}
          {Array.from({ length: boardSize }).map((_, r) =>
            Array.from({ length: boardSize }).map((__, c) => {
              const x = geom.cellX(c);
              const y = geom.cellY(r);
              const isLegal = legalKeySet.has(`${r},${c}`);
              const isLastFrom = lastMove?.from?.r === r && lastMove?.from?.c === c;
              const baseFill = getCellBaseFill(r, c);

              return (
                <g
                  key={`cell-${r}-${c}`}
                  onClick={
                    isLegal && !effectiveOrientation
                      ? (ev) => {
                          ev.stopPropagation();
                          onMove({ r, c });
                        }
                      : undefined
                  }
                  className={isLegal && !effectiveOrientation ? 'cursor-pointer group' : undefined}
                >
                  <rect
                    x={x}
                    y={y}
                    width={geom.cellSize}
                    height={geom.cellSize}
                    rx={geom.rx}
                    fill={isLegal && activePlayer ? activePlayer.dimBg : baseFill}
                    stroke={
                      isLegal && activePlayer
                        ? activePlayer.color
                        : isLastFrom
                          ? 'rgba(255,255,255,0.2)'
                          : 'rgba(255,255,255,0.04)'
                    }
                    strokeOpacity={isLegal ? 0.72 : 1}
                    strokeWidth={isLegal ? 2 : 1}
                    className={isLegal ? 'transition-all duration-150 group-hover:brightness-125' : undefined}
                  />
                  <rect
                    x={x + 2}
                    y={y + 1.5}
                    width={geom.cellSize - 4}
                    height={3.5}
                    rx={1.75}
                    fill="rgba(255,255,255,0.04)"
                    pointerEvents="none"
                  />

                  {/* Legal move target dot */}
                  {isLegal && activePlayer && (
                    <circle
                      cx={x + geom.cellSize / 2}
                      cy={y + geom.cellSize / 2}
                      r={geom.cellSize * 0.145}
                      fill={activePlayer.color}
                      opacity={0.96}
                      pointerEvents="none"
                      style={{
                        transformOrigin: `${x + geom.cellSize / 2}px ${y + geom.cellSize / 2}px`,
                      }}
                      className="animate-target-pulse"
                    />
                  )}
                </g>
              );
            })
          )}

          {/* Landing ripple effect on most recent move */}
          {lastMove?.to && lastMovePlayer && (
            <circle
              key={`ripple-${lastMove.timestamp}`}
              cx={geom.cellCenterX(lastMove.to.c)}
              cy={geom.cellCenterY(lastMove.to.r)}
              r={geom.cellSize * 0.42}
              fill="none"
              stroke={lastMovePlayer.color}
              strokeWidth={4}
              pointerEvents="none"
              style={{
                transformOrigin: `${geom.cellCenterX(lastMove.to.c)}px ${geom.cellCenterY(lastMove.to.r)}px`,
              }}
              className="animate-tile-ripple"
            />
          )}

          {/* Optional shortest path guide polyline */}
          {showPathHint && viewerPlayer && pathHintCells.length > 1 && (
            <polyline
              points={pathHintCells
                .map((p) => `${geom.cellCenterX(p.c)},${geom.cellCenterY(p.r)}`)
                .join(' ')}
              fill="none"
              stroke={viewerPlayer.color}
              strokeWidth="4"
              strokeDasharray="6 12"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.42}
              pointerEvents="none"
            />
          )}

          {/* Groove anchor dots while dragging or placing barriers */}
          {effectiveOrientation && isMyTurn && game.phase === 'playing' && (
            <g pointerEvents="none" opacity={dragWall?.active ? 0.55 : 0.36}>
              {Array.from({ length: maxWallIdx + 1 }).map((_, r) =>
                Array.from({ length: maxWallIdx + 1 }).map((__, c) => {
                  const isSnapped =
                    activePreviewAnchor &&
                    activePreviewAnchor.r === r &&
                    activePreviewAnchor.c === c;
                  return (
                    <circle
                      key={`anc-${r}-${c}`}
                      cx={geom.anchorX(c)}
                      cy={geom.anchorY(r)}
                      r={isSnapped ? 5.5 : 3}
                      fill={isSnapped ? '#F8FAFC' : '#94A3B8'}
                    />
                  );
                })
              )}
            </g>
          )}

          {/* Placed luminous white barriers with animated drop & shockwave */}
          {game.walls.map((w, idx) => {
            const { x1, y1, x2, y2 } = getWallLineCoords(w.r, w.c, w.o);
            const isNewest =
              lastWall && lastWall.r === w.r && lastWall.c === w.c && lastWall.o === w.o;
            const owner = game.players.find((p) => p.seatIndex === w.placedBy);
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;
            return (
              <g
                key={`wall-${w.r}-${w.c}-${w.o}-${idx}`}
                filter="url(#wall-shadow)"
                className={isNewest ? 'animate-wall-pop' : undefined}
                style={{ transformOrigin: `${midX}px ${midY}px` }}
                pointerEvents="none"
              >
                {isNewest && owner && (
                  <line
                    key={`wave-${lastAction?.timestamp}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={owner.color}
                    strokeLinecap="round"
                    className="animate-wall-wave"
                  />
                )}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={theme.wallColor}
                  strokeWidth={geom.wallStroke}
                  strokeLinecap="round"
                />
                {owner && (
                  <circle cx={midX} cy={midY} r={2.6} fill={owner.color} opacity={0.72} />
                )}
              </g>
            );
          })}

          {/* Magnetic snapped barrier preview */}
          {wallPreview && (
            <g pointerEvents="none">
              {(() => {
                const { x1, y1, x2, y2 } = getWallLineCoords(
                  wallPreview.r,
                  wallPreview.c,
                  wallPreview.o
                );
                const valid = wallPreview.validation.valid;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                return (
                  <>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={valid ? theme.wallGhostValid : '#FF4D4F'}
                      strokeWidth={geom.wallStroke + 7}
                      strokeLinecap="round"
                      opacity={valid ? 0.28 : 0.3}
                    />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={valid ? theme.wallGhostValid : '#FF4D4F'}
                      strokeWidth={geom.wallStroke}
                      strokeLinecap="round"
                      strokeDasharray={valid ? undefined : '16 12'}
                      opacity={valid ? 0.92 : 0.96}
                    />
                    {!valid && (
                      <g transform={`translate(${mx}, ${my})`}>
                        <circle r={15} fill="#1E1418" stroke="#FF4D4F" strokeWidth={2.5} />
                        <path
                          d="M-5.2 -5.2L5.2 5.2M5.2 -5.2L-5.2 5.2"
                          stroke="#FF6B6B"
                          strokeWidth={3}
                          strokeLinecap="round"
                        />
                      </g>
                    )}
                  </>
                );
              })()}
            </g>
          )}

          {/* Player Pawns — smooth slide + hop/jump bounce */}
          {game.players.map((p) => {
            const cx = geom.cellCenterX(p.pos.c);
            const cy = geom.cellCenterY(p.pos.r);
            const isActive = game.phase === 'playing' && game.activeSeat === p.seatIndex;
            const justMoved = lastMove && lastMove.seatIndex === p.seatIndex;
            const isJumpMove = justMoved && Boolean(lastMove.isJump);
            const isWinner =
              game.phase === 'finished' &&
              (game.winnerSeat === p.seatIndex ||
                (game.mode === 'teams' && game.winnerTeam && p.team === game.winnerTeam));

            return (
              <g
                key={`pawn-${p.id}`}
                style={{
                  transform: `translate(${cx}px, ${cy}px)`,
                  transition: 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
                pointerEvents="none"
              >
                <g
                  key={justMoved ? `hop-${lastMove.timestamp}` : `idle-${p.id}`}
                  className={
                    justMoved ? (isJumpMove ? 'animate-pawn-jump' : 'animate-pawn-hop') : undefined
                  }
                >
                  {(isActive || isWinner) && (
                    <g className="animate-turn-ring">
                      <circle
                        r={geom.pawnRadius * 1.38}
                        fill="none"
                        stroke={isWinner ? '#FDE047' : '#F8FAFC'}
                        strokeWidth={boardSize >= 11 ? 3.8 : 4.5}
                        strokeDasharray={boardSize >= 11 ? '12 10' : '15 12'}
                        strokeLinecap="round"
                        opacity={0.95}
                      />
                    </g>
                  )}

                  <g filter="url(#pawn-shadow)">
                    <circle r={geom.pawnRadius} fill={p.color} />
                    <circle
                      r={geom.pawnRadius * 0.78}
                      fill="none"
                      stroke="rgba(255,255,255,0.28)"
                      strokeWidth={2.2}
                    />
                    <circle r={geom.pawnRadius * 0.66} fill="rgba(255,255,255,0.14)" />
                    <ellipse
                      cx={0}
                      cy={-geom.pawnRadius * 0.27}
                      rx={geom.pawnRadius * 0.4}
                      ry={geom.pawnRadius * 0.2}
                      fill="rgba(255,255,255,0.28)"
                    />
                  </g>

                  {game.mode !== '1v1' && (
                    <text
                      y={geom.pawnRadius * 0.22}
                      textAnchor="middle"
                      fill="#111318"
                      fontSize={boardSize >= 11 ? 13 : 16}
                      fontWeight="800"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {p.goalArrow}
                    </text>
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
