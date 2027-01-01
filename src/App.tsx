import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyGameAction,
  CellPos,
  ChatMessage,
  chooseBotAction,
  createInitialLocalGame,
  createNextRoundState,
  GameMode,
  GameSnapshot,
  recordRoundResignWin,
  SeriesTarget,
  TurnTimerOption,
  WallOrientation,
} from '../shared/gameEngine';
import { HomeHub } from './components/HomeHub';
import { HowToPlayModal } from './components/HowToPlayModal';
import { LobbyRoom } from './components/LobbyRoom';
import { MatchArena } from './components/MatchArena';
import { soundEngine } from './lib/audio';
import { p2pClient, P2PEvent } from './lib/p2pClient';
import {
  BOARD_THEMES,
  BoardThemeId,
  loadSavedTheme,
  saveTheme,
  THEME_ORDER,
} from './lib/themes';

const NAME_STORAGE_KEY = 'barrier_player_name';

type SessionMode = 'home' | 'online' | 'local';

export default function App() {
  const [sessionMode, setSessionMode] = useState<SessionMode>('home');
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem(NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [p2pStatus, setP2pStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string>('');
  const myPlayerIdRef = useRef<string>('');
  const prevTurnRef = useRef<string>('');

  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [themeId, setThemeId] = useState<BoardThemeId>(() => loadSavedTheme());
  const [toast, setToast] = useState<{ text: string; kind: 'info' | 'error' } | null>(null);
  const [authUser, setAuthUser] = useState<{ uid: string; displayName: string | null } | null>(null);

  const [joinPromptCode, setJoinPromptCode] = useState<string | null>(null);
  const [joinPromptNeedsPasscode, setJoinPromptNeedsPasscode] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const localBotTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  myPlayerIdRef.current = myPlayerId;

  useEffect(() => {
    const unsub = p2pClient.onAuthChange((user) => {
      if (user) {
        setAuthUser({ uid: user.uid, displayName: user.displayName });
        setPlayerName((curr) => {
          if (curr.trim()) return curr;
          const first = (user.displayName || '').trim().split(/\s+/)[0]?.slice(0, 20) || '';
          if (first) {
            try {
              localStorage.setItem(NAME_STORAGE_KEY, first);
            } catch {
              // ignore
            }
          }
          return first || curr;
        });
      } else {
        setAuthUser(null);
      }
    });
    return unsub;
  }, []);

  const showToast = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ text, kind });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const handleNameChange = (name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem(NAME_STORAGE_KEY, name);
    } catch {
      // ignore
    }
  };

  const handleCycleTheme = useCallback(() => {
    setThemeId((curr) => {
      const next = THEME_ORDER[(THEME_ORDER.indexOf(curr) + 1) % THEME_ORDER.length];
      saveTheme(next);
      return next;
    });
  }, []);

  const playFeedbackForState = useCallback((next: GameSnapshot, prev: GameSnapshot | null) => {
    if (next.phase === 'finished' && prev?.phase !== 'finished') {
      soundEngine.playVictory();
      return;
    }
    const act = next.lastAction;
    if (act && act.timestamp !== prev?.lastAction?.timestamp) {
      if (act.type === 'wall') {
        soundEngine.playWall();
      } else if ((act.type === 'move' || act.type === 'timeout') && act.from && act.to) {
        const isJump = Math.abs(act.to.r - act.from.r) + Math.abs(act.to.c - act.from.c) > 1;
        soundEngine.playMove(isJump);
      }
    }
    const turnKey = `${next.roomCode}-${next.phase}-${next.turnNumber}-${next.activeSeat}`;
    if (
      next.phase === 'playing' &&
      turnKey !== prevTurnRef.current &&
      prev &&
      prev.turnNumber < next.turnNumber
    ) {
      const me = next.players.find((p) => p.id === myPlayerIdRef.current);
      if (me && next.activeSeat === me.seatIndex) {
        soundEngine.playTurnChime();
      }
    }
    prevTurnRef.current = turnKey;
  }, []);

  useEffect(() => {
    const unsub = p2pClient.onEvent((ev: P2PEvent) => {
      if (ev.type === 'status') {
        setP2pStatus(ev.status);
        return;
      }

      if (ev.type === 'room:joined') {
        setMyPlayerId(ev.playerId);
        setGame(ev.state);
        setChat(ev.chat ?? []);
        setSessionMode('online');
        setJoinPromptCode(null);
        setJoinPromptNeedsPasscode(false);
        setJoinError(null);
        soundEngine.playClick();
        return;
      }

      if (ev.type === 'room:state') {
        setGame((prev) => {
          playFeedbackForState(ev.state, prev);
          return ev.state;
        });
        return;
      }

      if (ev.type === 'room:left') {
        setGame(null);
        setChat([]);
        setMyPlayerId('');
        setSessionMode('home');
        setP2pStatus('idle');
        return;
      }

      if (ev.type === 'room:kicked') {
        setGame(null);
        setChat([]);
        setMyPlayerId('');
        setSessionMode('home');
        setP2pStatus('idle');
        showToast(ev.message, 'error');
        return;
      }

      if (ev.type === 'room:notice') {
        showToast(ev.message, 'info');
        return;
      }

      if (ev.type === 'chat:message') {
        setChat((prev) => {
          if (prev.some((m) => m.id === ev.message.id)) return prev;
          return [...prev.slice(-59), ev.message];
        });
        return;
      }

      if (ev.type === 'error') {
        if (ev.code === 'PASSCODE_REQUIRED' || ev.code === 'WRONG_PASSCODE') {
          if (ev.roomCode) setJoinPromptCode(ev.roomCode);
          setJoinPromptNeedsPasscode(true);
          setJoinError(ev.message);
          setP2pStatus('idle');
          soundEngine.playInvalid();
          return;
        }
        if (ev.code === 'ROOM_NOT_FOUND' || ev.code === 'ROOM_FULL' || ev.code === 'GAME_STARTED') {
          setJoinError(ev.message);
          setP2pStatus('idle');
        }
        showToast(ev.message, 'error');
        soundEngine.playInvalid();
      }
    });

    // Check URL ?room=CODE invite link
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room')?.trim().toUpperCase();
    if (inviteCode) {
      setJoinPromptCode(inviteCode);
      setJoinPromptNeedsPasscode(false);
      window.history.replaceState({}, '', window.location.pathname);
    }

    return () => {
      unsub();
      if (localBotTimerRef.current) window.clearTimeout(localBotTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [playFeedbackForState, showToast]);

  // Schedule AI bot turns during local Play vs Bot matches
  useEffect(() => {
    if (localBotTimerRef.current) {
      window.clearTimeout(localBotTimerRef.current);
      localBotTimerRef.current = null;
    }
    if (sessionMode !== 'local' || !game || game.phase !== 'playing') return;

    const active = game.players.find((p) => p.seatIndex === game.activeSeat);
    if (!active || !active.isBot) return;

    localBotTimerRef.current = window.setTimeout(() => {
      localBotTimerRef.current = null;
      setGame((curr) => {
        if (!curr || curr.phase !== 'playing') return curr;
        const currActive = curr.players.find((p) => p.seatIndex === curr.activeSeat);
        if (!currActive || !currActive.isBot) return curr;
        const botAction = chooseBotAction(curr, currActive.seatIndex);
        const res = applyGameAction(curr, currActive.seatIndex, botAction);
        if (res.ok) {
          playFeedbackForState(res.state, curr);
          return res.state;
        }
        return curr;
      });
    }, 640);

    return () => {
      if (localBotTimerRef.current) {
        window.clearTimeout(localBotTimerRef.current);
        localBotTimerRef.current = null;
      }
    };
  }, [sessionMode, game, playFeedbackForState]);

  const effectiveName = playerName.trim() || 'Player';

  const handleCreateRoom = (opts: {
    roomName: string;
    mode: GameMode;
    passcode: string;
    turnTimerSec: TurnTimerOption;
    seriesTarget: SeriesTarget;
    wallsEach: number;
  }) => {
    void p2pClient.createRoom({
      playerName: effectiveName,
      roomName: opts.roomName,
      mode: opts.mode,
      passcode: opts.passcode,
      turnTimerSec: opts.turnTimerSec,
      seriesTarget: opts.seriesTarget,
      wallsEach: opts.wallsEach,
    });
  };

  const handleJoinRoom = (roomCode: string, passcode: string) => {
    setJoinError(null);
    void p2pClient.joinRoom({
      roomCode,
      playerName: effectiveName,
      passcode,
    });
  };

  const handlePlayLocalBot = (mode: GameMode, seriesTarget: SeriesTarget = 1, wallsEach?: number) => {
    if (localBotTimerRef.current) {
      window.clearTimeout(localBotTimerRef.current);
      localBotTimerRef.current = null;
    }
    const localGame = createInitialLocalGame(mode, effectiveName, 0, seriesTarget, wallsEach);
    setGame(localGame);
    setMyPlayerId('local-human');
    setChat([]);
    setSessionMode('local');
    soundEngine.playClick();
  };

  const handleMove = (to: CellPos) => {
    if (!game) return;
    if (sessionMode === 'online') {
      p2pClient.sendAction('game:action', { action: { type: 'move', to } });
      return;
    }
    const me = game.players.find((p) => p.id === myPlayerId);
    if (!me) return;
    const res = applyGameAction(game, me.seatIndex, { type: 'move', to });
    if (res.ok) {
      playFeedbackForState(res.state, game);
      setGame(res.state);
    } else {
      showToast(res.message, 'error');
      soundEngine.playInvalid();
    }
  };

  const handlePlaceWall = (r: number, c: number, o: WallOrientation) => {
    if (!game) return;
    if (sessionMode === 'online') {
      p2pClient.sendAction('game:action', { action: { type: 'wall', r, c, o } });
      return;
    }
    const me = game.players.find((p) => p.id === myPlayerId);
    if (!me) return;
    const res = applyGameAction(game, me.seatIndex, { type: 'wall', r, c, o });
    if (res.ok) {
      playFeedbackForState(res.state, game);
      setGame(res.state);
    } else {
      showToast(res.message, 'error');
      soundEngine.playInvalid();
    }
  };

  const handleRestart = () => {
    if (!game) return;
    if (sessionMode === 'online') {
      p2pClient.sendAction('game:restart');
    } else {
      handlePlayLocalBot(game.mode, game.seriesTarget ?? 1, game.wallsEach);
    }
  };

  const handleNextRound = () => {
    if (!game) return;
    if (sessionMode === 'online') {
      p2pClient.sendAction('game:next_round');
    } else {
      setGame((curr) => (curr ? createNextRoundState(curr, false) : curr));
      soundEngine.playClick();
    }
  };

  const handleResign = () => {
    if (!game) return;
    if (sessionMode === 'online') {
      p2pClient.sendAction('game:resign');
    } else {
      const me = game.players.find((p) => p.id === myPlayerId) ?? game.players[0];
      setGame(recordRoundResignWin(game, me));
    }
  };

  const handleExit = () => {
    if (localBotTimerRef.current) {
      window.clearTimeout(localBotTimerRef.current);
      localBotTimerRef.current = null;
    }
    if (sessionMode === 'online') {
      p2pClient.leaveRoom();
      return;
    }
    setGame(null);
    setChat([]);
    setMyPlayerId('');
    setSessionMode('home');
  };

  return (
    <>
      {sessionMode === 'online' && game && game.phase === 'lobby' ? (
        <LobbyRoom
          game={game}
          myPlayerId={myPlayerId}
          chat={chat}
          theme={BOARD_THEMES[themeId]}
          onCycleTheme={handleCycleTheme}
          onLeave={handleExit}
          onChangeMode={(mode) => p2pClient.sendAction('lobby:mode', { mode })}
          onChangeTimer={(turnTimerSec) => p2pClient.sendAction('lobby:timer', { turnTimerSec })}
          onChangeSeries={(seriesTarget) => p2pClient.sendAction('lobby:series', { seriesTarget })}
          onChangeWalls={(wallsEach) => p2pClient.sendAction('lobby:walls', { wallsEach })}
          onRename={(name) => {
            handleNameChange(name);
            p2pClient.sendAction('lobby:rename', { name });
          }}
          onAddBot={() => p2pClient.sendAction('lobby:add_bot')}
          onFillBots={() => p2pClient.sendAction('lobby:fill_bots')}
          onRemovePlayer={(targetId) => p2pClient.sendAction('lobby:remove_player', { targetId })}
          onSwapSeats={(seatA, seatB) => p2pClient.sendAction('lobby:swap_seat', { seatA, seatB })}
          onStartGame={() => p2pClient.sendAction('lobby:start')}
          onSendChat={(text) => p2pClient.sendAction('chat:send', { text })}
        />
      ) : (sessionMode === 'online' || sessionMode === 'local') && game ? (
        <MatchArena
          game={game}
          myPlayerId={myPlayerId}
          isOnline={sessionMode === 'online'}
          chat={chat}
          muted={muted}
          theme={BOARD_THEMES[themeId]}
          onCycleTheme={handleCycleTheme}
          onToggleMute={() => setMuted(soundEngine.toggleMute())}
          onMove={handleMove}
          onPlaceWall={handlePlaceWall}
          onInvalidWall={(message) => {
            showToast(message, 'error');
            soundEngine.playInvalid();
          }}
          onRestart={handleRestart}
          onNextRound={handleNextRound}
          onBackToLobby={() => p2pClient.sendAction('game:to_lobby')}
          onExit={handleExit}
          onResign={handleResign}
          onSendChat={(text) => p2pClient.sendAction('chat:send', { text })}
          onOpenHowToPlay={() => setShowHowToPlay(true)}
        />
      ) : (
        <HomeHub
          p2pStatus={p2pStatus}
          playerName={playerName}
          signedInName={authUser?.displayName ?? null}
          onSignIn={() => void p2pClient.signInWithGoogle()}
          onSignOut={() => void p2pClient.signOut()}
          theme={BOARD_THEMES[themeId]}
          onCycleTheme={handleCycleTheme}
          onChangePlayerName={handleNameChange}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onPlayLocalBot={handlePlayLocalBot}
          onOpenHowToPlay={() => setShowHowToPlay(true)}
          joinPromptCode={joinPromptCode}
          joinPromptNeedsPasscode={joinPromptNeedsPasscode}
          joinError={joinError}
          onClearJoinPrompt={() => {
            setJoinPromptCode(null);
            setJoinPromptNeedsPasscode(false);
            setJoinError(null);
          }}
        />
      )}

      <HowToPlayModal open={showHowToPlay} onClose={() => setShowHowToPlay(false)} />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl text-xs font-semibold shadow-[0_14px_32px_-8px_rgba(0,0,0,0.85)] pointer-events-none transition-all ${
            toast.kind === 'error'
              ? 'bg-[#2A181B] text-[#FF8A88] ring-1 ring-[#FF5E5B]/50'
              : 'bg-[#1D212B] text-[#F1F3F7] ring-1 ring-white/12'
          }`}
        >
          {toast.text}
        </div>
      )}
    </>
  );
}
