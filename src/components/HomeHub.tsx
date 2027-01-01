import { useState } from 'react';
import {
  ArrowRight,
  Bot,
  ChevronRight,
  HelpCircle,
  Lock,
  Palette,
  Plus,
  Users,
  X,
} from 'lucide-react';
import {
  GameMode,
  MAX_WALLS_EACH,
  MIN_WALLS_EACH,
  MODE_INFO,
  SeriesTarget,
  TurnTimerOption,
} from '../../shared/gameEngine';
import { BoardTheme } from '../lib/themes';
import { NeverfearLogo } from './BrandMark';

interface HomeHubProps {
  p2pStatus: 'idle' | 'connecting' | 'connected' | 'error';
  playerName: string;
  signedInName?: string | null;
  onSignIn?: () => void;
  onSignOut?: () => void;
  theme?: BoardTheme;
  onCycleTheme?: () => void;
  onChangePlayerName: (name: string) => void;
  onCreateRoom: (opts: {
    roomName: string;
    mode: GameMode;
    passcode: string;
    turnTimerSec: TurnTimerOption;
    seriesTarget: SeriesTarget;
    wallsEach: number;
  }) => void;
  onJoinRoom: (roomCode: string, passcode: string) => void;
  onPlayLocalBot: (mode: GameMode, seriesTarget: SeriesTarget, wallsEach: number) => void;
  onOpenHowToPlay: () => void;
  joinPromptCode: string | null;
  joinPromptNeedsPasscode: boolean;
  joinError: string | null;
  onClearJoinPrompt: () => void;
}

function HeroMiniBoard() {
  const cells = 7;
  const size = 360;
  const pad = 20;
  const gap = 8;
  const cell = (size - pad * 2 - gap * (cells - 1)) / cells;
  const step = cell + gap;

  const cx = (c: number) => pad + c * step + cell / 2;
  const cy = (r: number) => pad + r * step + cell / 2;
  const ax = (c: number) => pad + (c + 1) * cell + c * gap + gap / 2;
  const ay = (r: number) => pad + (r + 1) * cell + r * gap + gap / 2;

  return (
    <div className="relative w-full max-w-[380px] mx-auto aspect-square rounded-[26px] bg-[#181A21] shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.08)] overflow-hidden select-none">
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full block" aria-hidden="true">
        <rect x={pad + 4} y={7} width={size - pad * 2 - 8} height={4} rx={2} fill="#FF5E5B" opacity={0.85} />
        <rect x={pad + 4} y={size - 11} width={size - pad * 2 - 8} height={4} rx={2} fill="#1CC8F2" opacity={0.85} />
        <rect x={7} y={pad + 4} width={4} height={size - pad * 2 - 8} rx={2} fill="#10B981" opacity={0.75} />
        <rect x={size - 11} y={pad + 4} width={4} height={size - pad * 2 - 8} rx={2} fill="#F5A623" opacity={0.75} />

        {Array.from({ length: cells }).map((_, r) =>
          Array.from({ length: cells }).map((__, c) => {
            let fill = '#2A2D36';
            if (r === 0 && c > 0 && c < cells - 1) fill = 'rgba(255,94,91,0.22)';
            if (r === cells - 1 && c > 0 && c < cells - 1) fill = 'rgba(28,200,242,0.2)';
            if (r === 5 && c === 3) fill = 'rgba(255,94,91,0.18)';
            return (
              <rect
                key={`${r}-${c}`}
                x={pad + c * step}
                y={pad + r * step}
                width={cell}
                height={cell}
                rx={8}
                fill={fill}
                stroke={r === 5 && c === 3 ? 'rgba(255,94,91,0.55)' : 'rgba(255,255,255,0.04)'}
                strokeWidth={r === 5 && c === 3 ? 1.5 : 1}
              />
            );
          })
        )}

        <circle cx={cx(3)} cy={cy(5)} r={6} fill="#FF5E5B" className="animate-target-pulse" style={{ transformOrigin: `${cx(3)}px ${cy(5)}px` }} />
        <circle cx={cx(2)} cy={cy(6)} r={5.5} fill="#FF5E5B" opacity={0.85} />
        <circle cx={cx(4)} cy={cy(6)} r={5.5} fill="#FF5E5B" opacity={0.85} />

        <line x1={pad + 2 * step + 2} y1={ay(2)} x2={pad + 3 * step + cell - 2} y2={ay(2)} stroke="#F8FAFC" strokeWidth={7} strokeLinecap="round" />
        <line x1={ax(4)} y1={pad + 2 * step + 2} x2={ax(4)} y2={pad + 3 * step + cell - 2} stroke="#F8FAFC" strokeWidth={7} strokeLinecap="round" />
        <line x1={ax(1)} y1={pad + 4 * step + 2} x2={ax(1)} y2={pad + 5 * step + cell - 2} stroke="#F8FAFC" strokeWidth={7} strokeLinecap="round" />
        <line x1={pad + 3 * step + 2} y1={ay(4)} x2={pad + 4 * step + cell - 2} y2={ay(4)} stroke="#F8FAFC" strokeWidth={7} strokeLinecap="round" />

        <circle cx={cx(3)} cy={cy(0)} r={13} fill="#1CC8F2" />
        <circle cx={cx(3)} cy={cy(0)} r={8.5} fill="rgba(255,255,255,0.22)" />
        <circle cx={cx(0)} cy={cy(3)} r={13} fill="#F5A623" />
        <circle cx={cx(0)} cy={cy(3)} r={8.5} fill="rgba(255,255,255,0.22)" />
        <circle cx={cx(6)} cy={cy(3)} r={13} fill="#10B981" />
        <circle cx={cx(6)} cy={cy(3)} r={8.5} fill="rgba(255,255,255,0.22)" />
        <g transform={`translate(${cx(3)}, ${cy(6)})`}>
          <g className="animate-turn-ring">
            <circle r={19} fill="none" stroke="#F8FAFC" strokeWidth={2.8} strokeDasharray="8 6" strokeLinecap="round" />
          </g>
          <circle r={13} fill="#FF5E5B" />
          <circle r={8.5} fill="rgba(255,255,255,0.24)" />
        </g>
      </svg>
    </div>
  );
}

export function HomeHub({
  p2pStatus,
  playerName,
  signedInName,
  onSignIn,
  onSignOut,
  theme,
  onCycleTheme,
  onChangePlayerName,
  onCreateRoom,
  onJoinRoom,
  onPlayLocalBot,
  onOpenHowToPlay,
  joinPromptCode,
  joinPromptNeedsPasscode,
  joinError,
  onClearJoinPrompt,
}: HomeHubProps) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showBotModal, setShowBotModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);

  const [createMode, setCreateMode] = useState<GameMode>('1v1v1v1');
  const [createSeries, setCreateSeries] = useState<SeriesTarget>(1);
  const [createWalls, setCreateWalls] = useState<number>(MODE_INFO['1v1v1v1'].wallsEach);
  const [botSeries, setBotSeries] = useState<SeriesTarget>(1);
  const [botWalls, setBotWalls] = useState<number>(MODE_INFO['1v1'].wallsEach);
  const [roomName, setRoomName] = useState('');
  const [createPasscode, setCreatePasscode] = useState('');
  const [turnTimerSec, setTurnTimerSec] = useState<TurnTimerOption>(0);

  const [quickCode, setQuickCode] = useState('');
  const [quickPasscode, setQuickPasscode] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualPasscode, setManualPasscode] = useState('');

  const isConnecting = p2pStatus === 'connecting';
  const activeJoinCode = joinPromptCode ?? (showJoinModal ? manualCode : null);
  const isJoinModalOpen = showJoinModal || Boolean(joinPromptCode);

  const handleSelectCreateMode = (m: GameMode) => {
    setCreateMode(m);
    setCreateWalls(MODE_INFO[m].wallsEach);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateRoom({
      roomName: roomName.trim(),
      mode: createMode,
      passcode: createPasscode.trim(),
      turnTimerSec,
      seriesTarget: createSeries,
      wallsEach: createWalls,
    });
    setShowCreateModal(false);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCode = (joinPromptCode ?? manualCode).trim().toUpperCase();
    if (!targetCode) return;
    onJoinRoom(targetCode, manualPasscode.trim());
  };

  const handleQuickJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCode = quickCode.trim().toUpperCase();
    if (!targetCode) return;
    setManualCode(targetCode);
    setManualPasscode(quickPasscode.trim());
    onJoinRoom(targetCode, quickPasscode.trim());
  };

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors duration-300 ${
        theme ? '' : 'bg-studio-canvas'
      }`}
      style={theme?.canvasStyle}
    >
      {/* Three-Zone Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-5 py-5 flex items-center justify-between gap-4 sm:gap-8">
        <NeverfearLogo size="md" />

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A5AEBF]">
          <a href="#join-online" className="hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0">
            Join Room
          </a>
          <button
            type="button"
            onClick={() => setShowBotModal(true)}
            className="hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Play vs Bot
          </button>
          <button
            type="button"
            onClick={onOpenHowToPlay}
            className="hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            How to Play
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {theme && onCycleTheme && (
            <button
              type="button"
              onClick={onCycleTheme}
              title={`Board theme: ${theme.label} (click to switch)`}
              aria-label={`Switch board theme (current: ${theme.label})`}
              className="relative w-10 h-10 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-[#CBD2DF] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Palette className="w-4 h-4" />
              <span
                className="absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full ring-1 ring-[#1A1D25]"
                style={{ backgroundColor: theme.swatch }}
                aria-hidden="true"
              />
            </button>
          )}
          {onSignIn && onSignOut && (
            <button
              type="button"
              onClick={signedInName ? onSignOut : onSignIn}
              title={signedInName ? `Signed in as ${signedInName} (click to sign out)` : 'Sign in with Google for online play'}
              className="hidden sm:flex px-3.5 py-2.5 rounded-xl bg-[#1A1D25] hover:bg-[#242834] text-[#CBD2DF] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {signedInName ? 'Sign out' : 'Sign in'}
            </button>
          )}
          <button
            type="button"
            disabled={isConnecting}
            onClick={() => setShowCreateModal(true)}
            className="px-5 py-2.5 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 shadow-[0_10px_24px_-10px_rgba(255,94,91,0.75)] cursor-pointer"
          >
            Create Lobby
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-5 pt-6 pb-14">
        {/* Hero Split */}
        <section className="grid lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-14 items-center pb-14">
          <div className="max-w-xl">
            <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#FF7875] mb-3">
              A Neverfear Studios Original
            </p>
            <h1
              className="text-5xl sm:text-6xl font-extrabold tracking-tight text-[#F8FAFC] leading-[1.03] mb-5"
              style={{ textWrap: 'balance' }}
            >
              BARRIER
            </h1>
            <p className="text-base sm:text-lg text-[#A5AEBF] leading-relaxed mb-7 max-w-lg">
              Race your piece to the opposite edge while dropping horizontal and vertical barriers to lengthen your opponents&apos; path. You can slow them down — you can never trap them.
            </p>

            {/* Quick player name input */}
            <div className="mb-6 max-w-sm">
              <label htmlFor="player-name-input" className="block text-xs font-medium text-[#8E96A8] mb-1.5">
                Your Display Name
              </label>
              <input
                id="player-name-input"
                type="text"
                value={playerName}
                onChange={(e) => onChangePlayerName(e.target.value)}
                maxLength={20}
                placeholder="Enter your nickname..."
                className="w-full px-4 py-2.5 rounded-xl bg-[#191C24] text-sm font-medium text-[#F8FAFC] placeholder:text-[#687082] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#FF5E5B]/70"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isConnecting}
                onClick={() => setShowCreateModal(true)}
                className="px-6 py-3 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer shadow-[0_14px_30px_-10px_rgba(255,94,91,0.7)] whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {isConnecting ? 'Connecting...' : 'Create Online Lobby'}
              </button>

              <button
                type="button"
                disabled={isConnecting}
                onClick={() => {
                  setManualCode('');
                  setManualPasscode('');
                  setShowJoinModal(true);
                }}
                className="px-5 py-3 rounded-xl bg-[#1D202A] hover:bg-[#272B38] disabled:opacity-60 text-[#F1F3F7] text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] whitespace-nowrap"
              >
                <Users className="w-4 h-4 text-[#1CC8F2]" />
                Join with Code
              </button>

              <button
                type="button"
                onClick={() => setShowBotModal(true)}
                className="px-5 py-3 rounded-xl bg-[#1D202A] hover:bg-[#272B38] text-[#F1F3F7] text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] whitespace-nowrap"
              >
                <Bot className="w-4 h-4 text-[#F5A623]" />
                Play vs Bot
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-6 text-xs text-[#80889C]">
              <span>1v1 Duel</span>
              <span aria-hidden="true">·</span>
              <span>1v1v1v1 Free-For-All</span>
              <span aria-hidden="true">·</span>
              <span>2v2 Teams</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenHowToPlay}
                className="inline-flex items-center gap-1 text-[#B7BFCE] hover:text-white transition-colors cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Rules
              </button>
            </div>
          </div>

          <div className="flex flex-col items-center">
            <HeroMiniBoard />
          </div>
        </section>

        {/* Direct Peer-to-Peer Join Panel */}
        <section id="join-online" className="pt-8 border-t border-white/8">
          <div className="grid lg:grid-cols-[1.1fr_0.9fr] gap-6 items-stretch">
            <form
              onSubmit={handleQuickJoinSubmit}
              className="rounded-2xl bg-[#161921] p-6 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] flex flex-col justify-between gap-5"
            >
              <div>
                <h2 className="text-lg font-bold text-[#F8FAFC] mb-1">Join a Friend&apos;s Lobby</h2>
                <p className="text-xs text-[#8E96A8]">
                  Enter the 6-letter room code your friend shared (plus passcode if locked). Connects directly browser-to-browser with no server fees.
                </p>
              </div>

              <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-3">
                <input
                  type="text"
                  value={quickCode}
                  onChange={(e) => setQuickCode(e.target.value.toUpperCase())}
                  maxLength={10}
                  placeholder="Room code (e.g. NF4K9P)"
                  required
                  className="w-full px-4 py-2.5 rounded-xl bg-[#111318] font-mono font-bold tracking-[0.14em] uppercase text-sm text-[#F8FAFC] placeholder:text-[#5C6475] placeholder:font-sans placeholder:tracking-normal placeholder:font-normal shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#1CC8F2]/70"
                />
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-[#687082] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    value={quickPasscode}
                    onChange={(e) => setQuickPasscode(e.target.value)}
                    maxLength={16}
                    placeholder="Passcode (optional)"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-[#111318] text-sm text-[#F8FAFC] placeholder:text-[#636B7E] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#1CC8F2]/70"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isConnecting}
                  className="px-5 py-2.5 rounded-xl bg-[#1CC8F2] hover:bg-[#3ad2f5] disabled:opacity-60 text-[#0E1117] text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isConnecting ? 'Joining...' : 'Join'}
                  {!isConnecting && <ArrowRight className="w-4 h-4" />}
                </button>
              </div>
              {joinError && !isJoinModalOpen && (
                <p className="text-xs font-medium text-[#FF7875] bg-[#FF5E5B]/10 rounded-xl px-3.5 py-2">
                  {joinError}
                </p>
              )}
            </form>

            <div className="rounded-2xl bg-[#161921] p-6 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] flex flex-col justify-center gap-3 text-xs text-[#9BA3B4]">
              <h3 className="text-sm font-semibold text-[#F1F3F7]">How Online Play Works</h3>
              <p>
                <span className="text-[#F8FAFC] font-semibold">1. Create a lobby</span> — pick 1v1, 1v1v1v1, or 2v2 Teams and set an optional passcode.
              </p>
              <p>
                <span className="text-[#F8FAFC] font-semibold">2. Send the code or invite link</span> — keep the host tab open while friends join straight to your browser.
              </p>
              <p>
                <span className="text-[#F8FAFC] font-semibold">3. Fill any open seats with bots</span> and start the race. Zero accounts, zero hosting costs.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Subtle footer */}
      <footer className="w-full max-w-6xl mx-auto px-5 py-6 border-t border-white/6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#747C90]">
        <span>© {new Date().getFullYear()} Neverfear Studios</span>
        <span>BARRIER · Free Peer-to-Peer Multiplayer</span>
      </footer>

      {/* Create Lobby Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreateSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#181B23] p-6 sm:p-7 shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.09)] space-y-5"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-xl font-bold text-[#F8FAFC]">Create Lobby</h2>
                <p className="text-xs text-[#8E96A8] mt-0.5">Direct peer-to-peer room — no server needed</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-[#CBD2DF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="create-player-name" className="block text-xs font-medium text-[#9BA3B4] mb-1.5">
                Your Name
              </label>
              <input
                id="create-player-name"
                type="text"
                value={playerName}
                onChange={(e) => onChangePlayerName(e.target.value)}
                maxLength={20}
                placeholder="Enter your nickname..."
                className="w-full px-4 py-2.5 rounded-xl bg-[#111318] text-sm text-[#F8FAFC] placeholder:text-[#636B7E] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#FF5E5B]/70"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9BA3B4] mb-1.5">Mode & Players</label>
              <div className="grid grid-cols-3 gap-2">
                {(['1v1', '1v1v1v1', 'teams'] as GameMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleSelectCreateMode(m)}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      createMode === m
                        ? 'bg-[#FF5E5B] text-white shadow-[0_8px_20px_-8px_rgba(255,94,91,0.8)]'
                        : 'bg-[#111318] text-[#9BA3B4] hover:text-white'
                    }`}
                  >
                    {m === '1v1' ? '1v1 (2P)' : m === '1v1v1v1' ? 'FFA (4P)' : '2v2 (4P)'}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#7E879B] mt-2">{MODE_INFO[createMode].summary}</p>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="create-walls-slider" className="font-medium text-[#9BA3B4]">
                  Barriers per Player
                </label>
                <span className="font-mono font-bold text-[#F8FAFC] tabular-nums">{createWalls}</span>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl bg-[#111318] flex items-center gap-3 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                <span className="text-[11px] text-[#6E768A] tabular-nums">{MIN_WALLS_EACH}</span>
                <input
                  id="create-walls-slider"
                  type="range"
                  min={MIN_WALLS_EACH}
                  max={MAX_WALLS_EACH}
                  step={1}
                  value={createWalls}
                  onChange={(e) => setCreateWalls(Number(e.target.value))}
                  className="flex-1 accent-[#FF5E5B] cursor-pointer"
                />
                <span className="text-[11px] text-[#6E768A] tabular-nums">{MAX_WALLS_EACH}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9BA3B4] mb-1.5">Format</label>
              <div className="grid grid-cols-2 gap-2">
                {([1, 2] as SeriesTarget[]).map((target) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => setCreateSeries(target)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      createSeries === target
                        ? 'bg-[#2B3140] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]'
                        : 'bg-[#111318] text-[#9BA3B4] hover:text-white'
                    }`}
                  >
                    {target === 1 ? 'Single Match' : 'Best of 3 Series'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="create-room-name" className="block text-xs font-medium text-[#9BA3B4] mb-1.5">
                Lobby Name <span className="text-[#687082]">(optional)</span>
              </label>
              <input
                id="create-room-name"
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                maxLength={32}
                placeholder="Friday Night Match"
                className="w-full px-4 py-2.5 rounded-xl bg-[#111318] text-sm text-[#F8FAFC] placeholder:text-[#636B7E] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#FF5E5B]/70"
              />
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-3">
              <div>
                <label htmlFor="create-passcode" className="block text-xs font-medium text-[#9BA3B4] mb-1.5">
                  Passcode <span className="text-[#687082]">(optional)</span>
                </label>
                <input
                  id="create-passcode"
                  type="password"
                  value={createPasscode}
                  onChange={(e) => setCreatePasscode(e.target.value)}
                  maxLength={16}
                  placeholder="Leave blank for open code"
                  className="w-full px-4 py-2.5 rounded-xl bg-[#111318] text-sm text-[#F8FAFC] placeholder:text-[#636B7E] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#FF5E5B]/70"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9BA3B4] mb-1.5">Turn Timer</label>
                <select
                  value={turnTimerSec}
                  onChange={(e) => setTurnTimerSec(Number(e.target.value) as TurnTimerOption)}
                  className="px-3 py-2.5 rounded-xl bg-[#111318] text-sm text-[#F8FAFC] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#FF5E5B]/70 cursor-pointer"
                >
                  <option value={0}>Off</option>
                  <option value={30}>30s</option>
                  <option value={60}>60s</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={isConnecting}
              className="w-full py-3 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {isConnecting ? 'Opening Lobby...' : 'Launch Lobby'}
            </button>
          </form>
        </div>
      )}

      {/* Join Lobby Modal (for Invite Links / Passcode Prompt) */}
      {isJoinModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setShowJoinModal(false);
            onClearJoinPrompt();
          }}
        >
          <form
            onSubmit={handleJoinSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#181B23] p-6 sm:p-7 shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.09)] space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-xl font-bold text-[#F8FAFC]">Join Lobby</h2>
                <p className="text-xs text-[#8E96A8] mt-0.5">
                  {joinPromptNeedsPasscode ? 'This lobby is protected with a passcode' : 'Enter the 6-character room code'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowJoinModal(false);
                  onClearJoinPrompt();
                }}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-[#CBD2DF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="join-name-input" className="block text-xs font-medium text-[#9BA3B4] mb-1.5">
                Your Name
              </label>
              <input
                id="join-name-input"
                type="text"
                value={playerName}
                onChange={(e) => onChangePlayerName(e.target.value)}
                maxLength={20}
                placeholder="Enter your nickname..."
                className="w-full px-4 py-2.5 rounded-xl bg-[#111318] text-sm text-[#F8FAFC] placeholder:text-[#636B7E] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#1CC8F2]/70"
              />
            </div>

            <div>
              <label htmlFor="join-code-input" className="block text-xs font-medium text-[#9BA3B4] mb-1.5">
                Room Code
              </label>
              <input
                id="join-code-input"
                type="text"
                value={activeJoinCode ?? ''}
                onChange={(e) => {
                  onClearJoinPrompt();
                  setManualCode(e.target.value.toUpperCase());
                }}
                maxLength={10}
                placeholder="NF4K9P"
                required
                className="w-full px-4 py-2.5 rounded-xl bg-[#111318] font-mono font-bold tracking-[0.2em] uppercase text-base text-[#F8FAFC] placeholder:text-[#5C6475] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#1CC8F2]/70"
              />
            </div>

            <div>
              <label htmlFor="join-passcode-input" className="block text-xs font-medium text-[#9BA3B4] mb-1.5">
                Passcode {joinPromptNeedsPasscode ? <span className="text-[#F5A623]">(required)</span> : <span className="text-[#687082]">(if locked)</span>}
              </label>
              <input
                id="join-passcode-input"
                type="password"
                value={manualPasscode}
                onChange={(e) => setManualPasscode(e.target.value)}
                maxLength={16}
                placeholder="Enter lobby passcode"
                className="w-full px-4 py-2.5 rounded-xl bg-[#111318] text-sm text-[#F8FAFC] placeholder:text-[#636B7E] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] focus:outline-none focus:ring-2 focus:ring-[#1CC8F2]/70"
              />
            </div>

            {joinError && (
              <p className="text-xs font-medium text-[#FF7875] bg-[#FF5E5B]/10 rounded-xl px-3.5 py-2">
                {joinError}
              </p>
            )}

            <button
              type="submit"
              disabled={isConnecting}
              className="w-full py-3 rounded-xl bg-[#1CC8F2] hover:bg-[#3ad2f5] disabled:opacity-60 text-[#0E1117] text-sm font-bold transition-colors cursor-pointer"
            >
              {isConnecting ? 'Connecting...' : 'Join Match'}
            </button>
          </form>
        </div>
      )}

      {/* Play vs Bot Mode Picker Modal */}
      {showBotModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowBotModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#181B23] p-6 sm:p-7 shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.09)] space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-xl font-bold text-[#F8FAFC]">Play vs Bot</h2>
                <p className="text-xs text-[#8E96A8] mt-0.5">Instant solo match with smart pathfinding AI</p>
              </div>
              <button
                type="button"
                onClick={() => setShowBotModal(false)}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-[#CBD2DF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              {([1, 2] as SeriesTarget[]).map((target) => (
                <button
                  key={target}
                  type="button"
                  onClick={() => setBotSeries(target)}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    botSeries === target
                      ? 'bg-[#2B3140] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]'
                      : 'bg-[#111318] text-[#9BA3B4] hover:text-white'
                  }`}
                >
                  {target === 1 ? 'Single Match' : 'Best of 3 Series'}
                </button>
              ))}
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="bot-walls-slider" className="font-medium text-[#9BA3B4]">
                  Barriers per Player
                </label>
                <span className="font-mono font-bold text-[#F8FAFC] tabular-nums">{botWalls}</span>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl bg-[#111318] flex items-center gap-3 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]">
                <span className="text-[11px] text-[#6E768A] tabular-nums">{MIN_WALLS_EACH}</span>
                <input
                  id="bot-walls-slider"
                  type="range"
                  min={MIN_WALLS_EACH}
                  max={MAX_WALLS_EACH}
                  step={1}
                  value={botWalls}
                  onChange={(e) => setBotWalls(Number(e.target.value))}
                  className="flex-1 accent-[#F5A623] cursor-pointer"
                />
                <span className="text-[11px] text-[#6E768A] tabular-nums">{MAX_WALLS_EACH}</span>
              </div>
            </div>

            <div className="space-y-2.5">
              {(['1v1', '1v1v1v1', 'teams'] as GameMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setShowBotModal(false);
                    onPlayLocalBot(m, botSeries, botWalls);
                  }}
                  className="w-full text-left p-4 rounded-2xl bg-[#12141A] hover:bg-[#1E222E] transition-colors flex items-center justify-between gap-3 cursor-pointer shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#F8FAFC]">{MODE_INFO[m].label}</p>
                    <p className="text-xs text-[#8E96A8] mt-0.5">{MODE_INFO[m].summary}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#8E96A8] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
