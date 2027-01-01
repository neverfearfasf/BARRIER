import { X } from 'lucide-react';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export function HowToPlayModal({ open, onClose }: HowToPlayModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-to-play-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-3xl bg-[#181B23] p-6 sm:p-8 shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.09)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#FF7875] mb-1">
              Neverfear Studios
            </p>
            <h2 id="how-to-play-title" className="text-2xl font-bold text-[#F8FAFC]">
              How to Play Barrier
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 text-[#CBD2DF] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#A5AEBF] leading-relaxed mb-6">
          On your turn, take <span className="text-[#F8FAFC] font-semibold">one action</span>: either{' '}
          <span className="text-[#F8FAFC] font-semibold">move your pawn</span> one square closer to your
          opposite edge, or <span className="text-[#F8FAFC] font-semibold">place a barrier</span> to force
          opponents onto a longer detour.
        </p>

        <div className="grid sm:grid-cols-2 gap-4 mb-6">
          {/* Diagram 1: Move & Jump */}
          <div className="rounded-2xl bg-[#12141A] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)]">
            <div className="flex items-center justify-center mb-3">
              <svg viewBox="0 0 180 120" className="w-full max-w-[200px] h-auto" aria-hidden="true">
                {[0, 1, 2].map((r) =>
                  [0, 1, 2, 3].map((c) => (
                    <rect
                      key={`${r}-${c}`}
                      x={18 + c * 37}
                      y={8 + r * 35}
                      width={31}
                      height={29}
                      rx={6}
                      fill="#2A2D36"
                    />
                  ))
                )}
                {/* Legal jump target */}
                <rect x={18 + 2 * 37} y={8} width={31} height={29} rx={6} fill="rgba(255,94,91,0.2)" stroke="#FF5E5B" strokeWidth="1.5" />
                <circle cx={33.5 + 2 * 37} cy={22.5} r={5} fill="#FF5E5B" />
                {/* Opponent pawn */}
                <circle cx={33.5 + 2 * 37} cy={22.5 + 35} r={10} fill="#1CC8F2" />
                {/* Your pawn */}
                <circle cx={33.5 + 2 * 37} cy={22.5 + 70} r={10} fill="#FF5E5B" />
                <circle cx={33.5 + 2 * 37} cy={22.5 + 70} r={14} fill="none" stroke="#F8FAFC" strokeWidth="2" strokeDasharray="5 4" />
                {/* Jump arc */}
                <path
                  d={`M ${33.5 + 2 * 37} ${22.5 + 60} Q ${33.5 + 2 * 37 + 26} ${22.5 + 35} ${33.5 + 2 * 37 + 4} ${28}`}
                  fill="none"
                  stroke="#FDE047"
                  strokeWidth="2"
                  strokeDasharray="3 3"
                />
              </svg>
            </div>
            <h3 className="text-sm font-semibold text-[#F1F3F7] mb-1">Move & Jump Pawns</h3>
            <p className="text-xs text-[#949DB0] leading-relaxed">
              Step orthogonally to any highlighted dot. Face-to-face with another pawn? Jump right over them — or step diagonally if blocked behind.
            </p>
          </div>

          {/* Diagram 2: Two Barrier Shapes & No-Trap Rule */}
          <div className="rounded-2xl bg-[#12141A] p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)]">
            <div className="flex items-center justify-center mb-3">
              <svg viewBox="0 0 180 120" className="w-full max-w-[200px] h-auto" aria-hidden="true">
                {[0, 1, 2].map((r) =>
                  [0, 1, 2, 3].map((c) => (
                    <rect
                      key={`${r}-${c}`}
                      x={18 + c * 37}
                      y={8 + r * 35}
                      width={31}
                      height={29}
                      rx={6}
                      fill="#2A2D36"
                    />
                  ))
                )}
                {/* Horizontal barrier */}
                <line x1={22} y1={40} x2={83} y2={40} stroke="#F8FAFC" strokeWidth="6" strokeLinecap="round" />
                {/* Vertical barrier */}
                <line x1={126} y1={12} x2={126} y2={68} stroke="#F8FAFC" strokeWidth="6" strokeLinecap="round" />
                {/* Blocked red X example */}
                <line x1={96} y1={75} x2={156} y2={75} stroke="#FF4D4F" strokeWidth="5" strokeLinecap="round" strokeDasharray="7 5" opacity="0.85" />
                <circle cx={126} cy={75} r={8} fill="#181216" stroke="#FF4D4F" strokeWidth="2" />
                <path d="M123 72L129 78M129 72L123 78" stroke="#FF6B6B" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </div>
            <h3 className="text-sm font-semibold text-[#F1F3F7] mb-1">Two Shapes, No Trapping</h3>
            <p className="text-xs text-[#949DB0] leading-relaxed">
              Use horizontal (<span className="font-mono text-white">—</span>) or vertical (<span className="font-mono text-white">|</span>) 2-tile barriers. They cannot overlap, cross, or completely seal off any player&apos;s path to their goal.
            </p>
          </div>
        </div>

        <div className="space-y-3 border-t border-white/8 pt-5 mb-6 text-xs text-[#A5AEBF]">
          <div className="flex items-start justify-between gap-4">
            <span className="font-semibold text-[#F1F3F7] shrink-0 w-28">1v1 Duel</span>
            <span>9×9 grid · 2 players · 10 barriers each. Race straight to the opposite tinted row to win.</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-semibold text-[#F1F3F7] shrink-0 w-28">1v1v1v1 FFA</span>
            <span>Spacious 11×11 grid · 4 players · 6 barriers each. Perfectly balanced 10-step start for every player.</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-semibold text-[#F1F3F7] shrink-0 w-28">2v2 Teams</span>
            <span>Spacious 11×11 grid · Team Ember (South & North) vs Team Tide (West & East). First teammate across wins.</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-semibold text-[#F1F3F7] shrink-0 w-28">Controls</span>
            <span><span className="text-[#F1F3F7]">Drag &amp; drop</span> either barrier line straight onto a groove — or click to toggle. Press <span className="font-mono text-[#E2E6EE]">R</span> / <span className="font-mono text-[#E2E6EE]">Space</span> to rotate, <span className="font-mono text-[#E2E6EE]">H</span>/<span className="font-mono text-[#E2E6EE]">V</span> to pick shape, <span className="font-mono text-[#E2E6EE]">Esc</span> to move.</span>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
