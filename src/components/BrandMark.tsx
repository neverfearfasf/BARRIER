import { useState } from 'react';

const STUDIO_LOGO_URL = `${import.meta.env.BASE_URL}assets/aistudio/ChatGPT_Image_Aug_18__2026__02_05_42_AM_6d0ae1f1.png`;

export function NeverfearLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const [imgFailed, setImgFailed] = useState(false);

  const frameClass =
    size === 'sm'
      ? 'h-6 w-[108px]'
      : size === 'lg'
        ? 'h-10 w-[184px]'
        : 'h-8 w-[144px]';

  const wordSize =
    size === 'sm'
      ? 'text-[11px] tracking-[0.16em]'
      : size === 'lg'
        ? 'text-sm tracking-[0.2em]'
        : 'text-xs tracking-[0.18em]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      {!imgFailed ? (
        <div className={`relative overflow-hidden shrink-0 ${frameClass}`}>
          <img
            src={STUDIO_LOGO_URL}
            alt="Neverfear Studios"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center scale-[1.06] mix-blend-lighten select-none"
            draggable={false}
          />
        </div>
      ) : (
        <span
          className={`font-extrabold uppercase text-[#F8FAFC] ${wordSize}`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          NEV<span className="text-[#E52521]">3</span>RF<span className="text-[#E52521]">3</span>AR.
        </span>
      )}
      {size !== 'sm' && (
        <span className="text-[10px] font-medium tracking-[0.2em] uppercase text-[#8A92A6] border-l border-white/12 pl-2.5">
          Studios
        </span>
      )}
    </div>
  );
}

export function TeamBadgeIcon({
  team,
  color,
  size = 12,
}: {
  team: 'ember' | 'tide';
  color: string;
  size?: number;
}) {
  if (team === 'ember') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
        <path d="M8 1.5L14.5 8L8 14.5L1.5 8L8 1.5Z" fill={color} fillOpacity="0.28" stroke={color} strokeWidth="1.8" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="M8 1.5L13.5 4V8.2C13.5 11.4 11.2 13.7 8 14.7C4.8 13.7 2.5 11.4 2.5 8.2V4L8 1.5Z"
        fill={color}
        fillOpacity="0.28"
        stroke={color}
        strokeWidth="1.8"
      />
    </svg>
  );
}
