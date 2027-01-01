import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Bot,
  Check,
  Copy,
  Crown,
  Lock,
  LogOut,
  Palette,
  Play,
  Plus,
  Send,
  Share2,
  Trash2,
  UserPen,
  WifiOff,
} from 'lucide-react';
import {
  ChatMessage,
  GameMode,
  GameSnapshot,
  getSeatConfigs,
  MAX_WALLS_EACH,
  MIN_WALLS_EACH,
  MODE_INFO,
  SeriesTarget,
  TEAM_META,
  TurnTimerOption,
} from '../../shared/gameEngine';
import { BoardTheme } from '../lib/themes';
import { NeverfearLogo, TeamBadgeIcon } from './BrandMark';

interface LobbyRoomProps {
  game: GameSnapshot;
  myPlayerId: string;
  chat: ChatMessage[];
  theme?: BoardTheme;
  onCycleTheme?: () => void;
  onLeave: () => void;
  onChangeMode: (mode: GameMode) => void;
  onChangeTimer: (sec: TurnTimerOption) => void;
  onChangeSeries: (target: SeriesTarget) => void;
  onChangeWalls: (wallsEach: number) => void;
  onRename: (name: string) => void;
  onAddBot: () => void;
  onFillBots: () => void;
  onRemovePlayer: (playerId: string) => void;
  onSwapSeats: (seatA: number, seatB: number) => void;
  onStartGame: () => void;
  onSendChat: (text: string) => void;
}

export function LobbyRoom({
  game,
  myPlayerId,
  chat,
  theme,
  onCycleTheme,
  onLeave,
  onChangeMode,
  onChangeTimer,
  onChangeSeries,
  onChangeWalls,
  onRename,
  onAddBot,
  onFillBots,
  onRemovePlayer,
  onSwapSeats,
  onStartGame,
  onSendChat,
}: LobbyRoomProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [swapSelected, setSwapSelected] = useState<number | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const me = game.players.find((p) => p.id === myPlayerId);
  const isHost = Boolean(me?.isHost);
  const seats = getSeatConfigs(game.mode);
  const maxPlayers = MODE_INFO[game.mode].maxPlayers;
  const currentWalls = game.wallsEach ?? MODE_INFO[game.mode].wallsEach;
  const openSlots = maxPlayers - game.players.length;
  const canStart = isHost && game.players.length === maxPlayers;

  useEffect(() => {
    if (!editingName && me) {
      setNameDraft(me.name);
    }
  }, [me?.name, editingName]);

  const submitName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim().slice(0, 20);
    if (cleaned && cleaned !== me?.name) {
      onRename(cleaned);
    }
    setEditingName(false);
  };

  useEffect(() => {
    setSwapSelected(null);
  }, [game.mode, game.players.length]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.length]);

  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(game.roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  const copyInviteLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(game.roomCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSeatClick = (seatIndex: number) => {
    if (!isHost) return;
    if (swapSelected === null) {
      setSwapSelected(seatIndex);
    } else if (swapSelected === seatIndex) {
      setSwapSelected(null);
    } else {
      onSwapSeats(swapSelected, seatIndex);
      setSwapSelected(null);
    }
  };

  const submitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatInput('');
  };

  const renderSeatCard = (seatIndex: number) => {
    const cfg = seats.find((s) => s.seatIndex === seatIndex)!;
    const player = game.players.find((p) => p.seatIndex === seatIndex);
    const isSelectedForSwap = swapSelected === seatIndex;
    const teamId = game.mode === 'teams' ? cfg.defaultTeam : null;

    return (
      <div
        key={seatIndex}
        onClick={() => isHost && player && handleSeatClick(seatIndex)}
        className={`relative rounded-2xl p-4 transition-all duration-150 ${
          isSelectedForSwap
            ? 'bg-[#262B38] ring-2 ring-[#FDE047]'
            : player
              ? 'bg-[#1D202A] hover:bg-[#222632]'
              : 'bg-[#14171E] border border-dashed border-white/12'
        } ${isHost && player ? 'cursor-pointer' : ''}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center"
              style={{
                backgroundColor: player ? cfg.palette.hex : 'rgba(255,255,255,0.06)',
                opacity: player ? 1 : 0.6,
              }}
            >
              {player ? (
                <div className="w-4 h-4 rounded-full bg-white/25" />
              ) : (
                <span className="text-xs font-semibold text-[#8A92A6]">{cfg.goalArrow}</span>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`font-semibold text-sm truncate ${player ? 'text-[#F8FAFC]' : 'text-[#737B8F]'}`}>
                  {player ? player.name : 'Open Seat'}
                </span>
                {player?.isHost && <Crown className="w-3.5 h-3.5 text-[#F5A623] shrink-0" aria-label="Host" />}
                {player?.isBot && <Bot className="w-3.5 h-3.5 text-[#8A92A6] shrink-0" aria-label="Bot" />}
                {player && !player.isBot && !player.connected && (
                  <WifiOff className="w-3.5 h-3.5 text-[#FF7875] shrink-0" aria-label="Disconnected" />
                )}
                {teamId && <TeamBadgeIcon team={teamId} color={cfg.palette.hex} size={13} />}
              </div>
              <p className="text-xs text-[#8A92A6] tabular-nums">
                {cfg.label} · {cfg.goalArrow} {cfg.goalLabel}
                {player && player.id === myPlayerId ? ' · You' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isHost && player && isSelectedForSwap && (
              <span className="text-[11px] font-medium text-[#FDE047] flex items-center gap-1">
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Pick seat
              </span>
            )}
            {isHost && player && player.id !== myPlayerId && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemovePlayer(player.id);
                }}
                title="Remove from lobby"
                aria-label={`Remove ${player.name}`}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-[#FF5E5B]/20 text-[#9BA3B4] hover:text-[#FF7875] flex items-center justify-center transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            {isHost && !player && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddBot();
                }}
                className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-[#E2E6EE] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Bot
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors duration-300 ${
        theme ? '' : 'bg-studio-canvas'
      }`}
      style={theme?.canvasStyle}
    >
      {/* Clean top bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-5 py-4 sm:py-5 flex items-center justify-between gap-3 sm:gap-6">
        <NeverfearLogo size="md" />
        <div className="flex items-center gap-2 shrink-0">
          {theme && onCycleTheme && (
            <button
              type="button"
              onClick={onCycleTheme}
              title={`Theme: ${theme.label} (click to switch)`}
              aria-label={`Switch board theme (current: ${theme.label})`}
              className="relative w-9 h-9 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-[#CBD2DF] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Palette className="w-4 h-4" />
              <span
                className="absolute bottom-1 right-1 w-2 h-2 rounded-full ring-1 ring-[#1A1D25]"
                style={{ backgroundColor: theme.swatch }}
                aria-hidden="true"
              />
            </button>
          )}
          {me && (
            editingName ? (
              <form onSubmit={submitName} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  maxLength={20}
                  autoFocus
                  aria-label="Your display name"
                  className="w-32 sm:w-40 px-3 py-1.5 rounded-xl bg-[#111318] text-xs font-medium text-[#F8FAFC] ring-1 ring-[#1CC8F2]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-xl bg-[#1CC8F2] text-[#0E1117] text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setNameDraft(me.name);
                  setEditingName(true);
                }}
                title="Change your display name"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-xs font-semibold text-[#E2E6EE] transition-colors cursor-pointer max-w-[150px]"
              >
                <UserPen className="w-3.5 h-3.5 text-[#1CC8F2] shrink-0" />
                <span className="truncate">{me.name}</span>
              </button>
            )
          )}
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-xs sm:text-sm font-medium text-[#CBD2DF] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 pb-10">
        <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
          {/* Left: Lobby Controls & Seats */}
          <section className="rounded-3xl bg-[#161921] p-6 sm:p-7 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.06)]">
            {/* Header row: Room title + shareable code */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/8">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#8E96A8] mb-1">
                  <span>{MODE_INFO[game.mode].label}</span>
                  <span aria-hidden="true">·</span>
                  <span>{game.players.length}/{maxPlayers} seated</span>
                  {game.hasPasscode && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-[#F5A623]">
                        <Lock className="w-3 h-3" />
                        Private
                      </span>
                    </>
                  )}
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC] tracking-tight">
                  {game.roomName}
                </h1>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={copyRoomCode}
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#20242F] hover:bg-[#282D3A] transition-colors cursor-pointer"
                  title="Copy room code"
                >
                  <span className="text-[11px] text-[#8E96A8] uppercase tracking-wider">Code</span>
                  <span className="font-mono font-bold tracking-[0.18em] text-[#F8FAFC] text-base tabular-nums">
                    {game.roomCode}
                  </span>
                  {copiedCode ? (
                    <Check className="w-4 h-4 text-[#10B981]" />
                  ) : (
                    <Copy className="w-4 h-4 text-[#8E96A8]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={copyInviteLink}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#20242F] hover:bg-[#282D3A] text-sm font-medium text-[#E2E6EE] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedLink ? <Check className="w-4 h-4 text-[#10B981]" /> : <Share2 className="w-4 h-4" />}
                  {copiedLink ? 'Copied' : 'Invite'}
                </button>
              </div>
            </div>

            {/* Mode, Barrier Limit Slider, Timer & Format */}
            <div className="grid sm:grid-cols-2 gap-4 py-5 border-b border-white/8">
              <div>
                <p className="text-xs text-[#8E96A8] mb-2">
                  Game Mode <span className="text-[#6E768A]">({maxPlayers} players max)</span>
                </p>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#111318]">
                  {(['1v1', '1v1v1v1', 'teams'] as GameMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onChangeMode(m)}
                      className={`px-2 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        game.mode === m
                          ? 'bg-[#282C38] text-[#F8FAFC] shadow-sm'
                          : 'text-[#8E96A8] hover:text-[#E2E6EE]'
                      } ${isHost ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      {m === '1v1' ? '1v1 (2P)' : m === '1v1v1v1' ? 'FFA (4P)' : '2v2 (4P)'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="text-[#8E96A8]">Barriers per Player</span>
                  <span className="font-mono font-bold text-[#F8FAFC] tabular-nums">{currentWalls}</span>
                </div>
                <div className="h-[42px] px-3.5 rounded-xl bg-[#111318] flex items-center gap-3">
                  <span className="text-[11px] text-[#6E768A] tabular-nums">{MIN_WALLS_EACH}</span>
                  <input
                    type="range"
                    min={MIN_WALLS_EACH}
                    max={MAX_WALLS_EACH}
                    step={1}
                    value={currentWalls}
                    disabled={!isHost}
                    onChange={(e) => onChangeWalls(Number(e.target.value))}
                    aria-label="Barriers per player"
                    className={`flex-1 accent-[#FF5E5B] ${isHost ? 'cursor-pointer' : 'opacity-60 cursor-default'}`}
                  />
                  <span className="text-[11px] text-[#6E768A] tabular-nums">{MAX_WALLS_EACH}</span>
                </div>
              </div>

              <div>
                <p className="text-xs text-[#8E96A8] mb-2">Turn Timer</p>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#111318]">
                  {([0, 30, 60] as TurnTimerOption[]).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onChangeTimer(sec)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                        game.turnTimerSec === sec
                          ? 'bg-[#282C38] text-[#F8FAFC] shadow-sm'
                          : 'text-[#8E96A8] hover:text-[#E2E6EE]'
                      } ${isHost ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      {sec === 0 ? 'Off' : `${sec}s`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs text-[#8E96A8] mb-2">Format</p>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#111318]">
                  {([1, 2] as SeriesTarget[]).map((target) => (
                    <button
                      key={target}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onChangeSeries(target)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        (game.seriesTarget ?? 1) === target
                          ? 'bg-[#282C38] text-[#F8FAFC] shadow-sm'
                          : 'text-[#8E96A8] hover:text-[#E2E6EE]'
                      } ${isHost ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      {target === 1 ? 'Single' : 'Best of 3'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Seat Layout */}
            <div className="py-6">
              <div className="flex items-center justify-between mb-4">
                <p className="text-xs text-[#8E96A8]">
                  {MODE_INFO[game.mode].summary}
                </p>
                {isHost && game.players.length > 1 && (
                  <span className="text-[11px] text-[#737B8F] hidden sm:inline">
                    Click two players to swap seats
                  </span>
                )}
              </div>

              {game.mode === 'teams' ? (
                <div className="grid sm:grid-cols-2 gap-5">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#FF7875]">
                      <TeamBadgeIcon team="ember" color={TEAM_META.ember.hex} size={14} />
                      <span>Team Ember</span>
                      <span className="text-[#737B8F] font-normal">· South & North</span>
                    </div>
                    {renderSeatCard(0)}
                    {renderSeatCard(2)}
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#4CD6F6]">
                      <TeamBadgeIcon team="tide" color={TEAM_META.tide.hex} size={14} />
                      <span>Team Tide</span>
                      <span className="text-[#737B8F] font-normal">· West & East</span>
                    </div>
                    {renderSeatCard(1)}
                    {renderSeatCard(3)}
                  </div>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3">
                  {seats.map((s) => renderSeatCard(s.seatIndex))}
                </div>
              )}
            </div>

            {/* Bottom Action Bar */}
            <div className="pt-5 border-t border-white/8 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-[#8E96A8]">
                {openSlots > 0
                  ? `Waiting for ${openSlots} more ${openSlots === 1 ? 'player' : 'players'} (or fill with AI bots).`
                  : isHost
                    ? 'All seats filled. Ready to launch.'
                    : 'All seats filled. Waiting for the host to start.'}
              </div>

              <div className="flex items-center gap-2.5">
                {isHost && openSlots > 0 && (
                  <button
                    type="button"
                    onClick={openSlots > 1 ? onFillBots : onAddBot}
                    className="px-4 py-2.5 rounded-xl bg-[#222632] hover:bg-[#2B3040] text-sm font-semibold text-[#E2E6EE] transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-2"
                  >
                    <Bot className="w-4 h-4" />
                    {openSlots > 1 ? `Fill ${openSlots} Bots` : 'Fill with Bot'}
                  </button>
                )}

                {isHost && (
                  <button
                    type="button"
                    disabled={!canStart}
                    onClick={onStartGame}
                    className={`px-6 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap ${
                      canStart
                        ? 'bg-[#FF5E5B] hover:bg-[#ff706d] text-white shadow-[0_12px_28px_-10px_rgba(255,94,91,0.7)] cursor-pointer'
                        : 'bg-[#232631] text-[#6B7387] cursor-not-allowed'
                    }`}
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Start Match
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Right: Live Lobby Chat */}
          <aside className="rounded-3xl bg-[#161921] flex flex-col h-[460px] lg:h-[520px] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.06)] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F3F7]">Lobby Chat</h2>
              <span className="text-xs text-[#737B8F] tabular-nums">{chat.length} messages</span>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
              {chat.length === 0 ? (
                <p className="text-xs text-[#737B8F] text-center py-8">
                  Say hello while everyone joins.
                </p>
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

            <form onSubmit={submitChat} className="p-3 border-t border-white/8 flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={220}
                placeholder="Write a message..."
                className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-[#111318] text-xs text-[#F1F3F7] placeholder:text-[#6B7387] focus:outline-none focus:ring-1 focus:ring-[#FF5E5B]/70"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="w-9 h-9 rounded-xl bg-[#262A36] hover:bg-[#313646] text-[#F1F3F7] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </aside>
        </div>
      </main>
    </div>
  );
}
