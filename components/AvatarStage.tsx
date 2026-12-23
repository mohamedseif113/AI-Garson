"use client";

import { subscribeAvatarLevel } from "@/lib/liveAvatar";
import type { VoiceState } from "@/lib/types";
import { useEffect, useState } from "react";

export function AvatarStage({
  state,
  caption,
  addedNote,
  shiftLeft = false,
}: {
  state: VoiceState;
  caption: string;
  addedNote?: string | null;
  shiftLeft?: boolean;
}) {
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [blink, setBlink] = useState(false);

  useEffect(() => subscribeAvatarLevel(setVoiceLevel), []);

  useEffect(() => {
    let t1 = 0;
    let t2 = 0;
    const schedule = () => {
      t1 = window.setTimeout(() => {
        setBlink(true);
        t2 = window.setTimeout(() => {
          setBlink(false);
          schedule();
        }, 130);
      }, 2600 + Math.random() * 2200);
    };
    schedule();
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const open = state === "speaking" ? Math.min(1, 0.12 + voiceLevel * 0.95) : 0;
  const mouthHeight = 2 + open * 15;
  const mouthWidth = 20 - open * 3;
  const headY = state === "speaking" ? -open * 2.5 : state === "listening" ? -1.5 : 0;
  const headRot = state === "listening" ? -1.8 : state === "thinking" ? 2.2 : 0;

  return (
    <div
      className="absolute inset-0 overflow-hidden bg-[radial-gradient(circle_at_50%_38%,#181c26_0%,#090c14_58%,#05070d_100%)]"
      data-state={state}
    >
      {/* Holographic dome aura */}
      <div
        className={`pointer-events-none absolute top-10 bottom-12 aspect-[3/4] max-w-full transition-all duration-500 ${
          shiftLeft
            ? "left-[36%] -translate-x-1/2 md:left-[42%] rtl:left-[64%] md:rtl:left-[58%]"
            : "left-1/2 -translate-x-1/2"
        }`}
      >
        <div
          className="absolute inset-x-[12%] top-[4%] bottom-[6%] rounded-[999px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.06)_0%,rgba(255,255,255,0.01)_45%,rgba(0,0,0,0.35)_100%)]"
          style={{
            boxShadow:
              state === "speaking"
                ? `0 0 ${30 + open * 38}px rgba(212,175,122,${0.22 + open * 0.4})`
                : state === "listening"
                  ? "0 0 32px rgba(52,211,153,0.28)"
                  : state === "thinking"
                    ? "0 0 28px rgba(251,191,36,0.22)"
                    : "0 0 24px rgba(0,0,0,0.45)",
          }}
        />
        {/* Reflective holographic base */}
        <div className="absolute bottom-[5%] left-1/2 h-8 w-[64%] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(ellipse_at_center,rgba(212,175,122,0.24)_0%,rgba(255,255,255,0.06)_55%,transparent_80%)]" />
      </div>

      {/* HeyHolo-style 3D Waiter Character (Full Fit, object-fit: contain) */}
      <div
        className={`absolute inset-y-6 w-full max-w-[min(92vw,78vh)] transition-all duration-500 ${
          shiftLeft
            ? "left-[36%] -translate-x-1/2 md:left-[42%] rtl:left-[64%] md:rtl:left-[58%]"
            : "left-1/2 -translate-x-1/2"
        }`}
      >
        <svg
          viewBox="0 0 260 320"
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full select-none drop-shadow-[0_14px_26px_rgba(0,0,0,0.65)]"
        >
          <defs>
            <radialGradient id="skinGrad" cx="45%" cy="38%" r="60%">
              <stop offset="0%" stopColor="#ffd7ba" />
              <stop offset="65%" stopColor="#ebb18c" />
              <stop offset="100%" stopColor="#c9855e" />
            </radialGradient>
            <linearGradient id="hairGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6c3422" />
              <stop offset="55%" stopColor="#4c2115" />
              <stop offset="100%" stopColor="#2e120b" />
            </linearGradient>
            <linearGradient id="shirtGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="70%" stopColor="#e8edf5" />
              <stop offset="100%" stopColor="#cfd7e6" />
            </linearGradient>
            <linearGradient id="vestGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#222631" />
              <stop offset="100%" stopColor="#0b0d12" />
            </linearGradient>
            <linearGradient id="reflectionGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0d111a" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#05070d" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Subtle stage reflection */}
          <ellipse cx="130" cy="288" rx="58" ry="12" fill="url(#reflectionGrad)" />

          {/* Arms (rolled-up white sleeves) */}
          <g>
            <path d="M84 180 C62 192, 54 226, 62 272 L78 272 C76 234, 82 210, 94 198 Z" fill="url(#shirtGrad)" />
            <path d="M176 180 C198 192, 206 226, 198 272 L182 272 C184 234, 178 210, 166 198 Z" fill="url(#shirtGrad)" />
            {/* Forearms / hands */}
            <path d="M62 246 L76 246 L79 282 L63 282 Z" fill="url(#skinGrad)" />
            <path d="M184 246 L198 246 L197 282 L181 282 Z" fill="url(#skinGrad)" />
            {/* Rolled cuffs */}
            <rect x="60" y="241" width="19" height="7" rx="3" fill="#dce3ef" />
            <rect x="181" y="241" width="19" height="7" rx="3" fill="#dce3ef" />
          </g>

          {/* Torso: White shirt + Black Vest + Bow tie */}
          <g>
            <path d="M88 175 L172 175 L164 282 L96 282 Z" fill="url(#shirtGrad)" />
            {/* Vest */}
            <path d="M88 175 L116 175 L130 222 L144 175 L172 175 L165 282 L95 282 Z" fill="url(#vestGrad)" />
            {/* Vest V-lapel highlight */}
            <path d="M116 175 L130 222 L144 175" fill="none" stroke="#363d4e" strokeWidth="2" />
            {/* Vest buttons */}
            <circle cx="130" cy="238" r="2.2" fill="#d4af7a" />
            <circle cx="130" cy="256" r="2.2" fill="#d4af7a" />
            {/* Gold Konuma Gel badge on chest */}
            <path d="M148 210 L156 205 L156 215 Z" fill="#38bdf8" />
            <text x="145" y="224" fill="#e5e7eb" fontSize="6.5" fontWeight="700" letterSpacing="0.6">
              GARSON
            </text>
            {/* Shirt collar */}
            <path d="M114 168 L130 182 L118 189 Z" fill="#f8fafc" />
            <path d="M146 168 L130 182 L142 189 Z" fill="#f8fafc" />
            {/* Black Bow Tie */}
            <path d="M117 175 L130 182 L117 189 Z" fill="#111318" />
            <path d="M143 175 L130 182 L143 189 Z" fill="#111318" />
            <rect x="127" y="178" width="6" height="8" rx="2" fill="#1f242e" />
          </g>

          {/* Neck */}
          <rect x="120" y="150" width="20" height="26" rx="8" fill="#dba07b" />

          {/* Head */}
          <g transform={`translate(0, ${headY}) rotate(${headRot} 130 112)`}>
            {/* Ears */}
            <ellipse cx="91" cy="116" rx="7.5" ry="12" fill="#e2a57e" />
            <ellipse cx="169" cy="116" rx="7.5" ry="12" fill="#e2a57e" />

            {/* Face */}
            <path
              d="M95 98 C95 72, 165 72, 165 98 C165 130, 152 156, 130 156 C108 156, 95 130, 95 98 Z"
              fill="url(#skinGrad)"
            />

            {/* Hair */}
            <path
              d="M93 102 C90 74, 110 56, 134 58 C156 59, 170 76, 167 102 C164 88, 152 80, 134 80 C116 80, 102 86, 93 102 Z"
              fill="url(#hairGrad)"
            />
            <path d="M114 60 C126 52, 148 54, 156 66 C142 64, 128 65, 114 60 Z" fill="#7a3c28" opacity="0.65" />

            {/* Eyebrows */}
            <path
              d={state === "listening" ? "M104 95 Q113 90 121 94" : "M104 97 Q113 93 121 97"}
              fill="none"
              stroke="#4c2115"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path
              d={state === "listening" ? "M139 94 Q147 90 156 95" : "M139 97 Q147 93 156 97"}
              fill="none"
              stroke="#4c2115"
              strokeWidth="3.5"
              strokeLinecap="round"
            />

            {/* Eyes */}
            {blink ? (
              <>
                <path d="M106 108 Q113 111 120 108" fill="none" stroke="#3b1d12" strokeWidth="2.5" strokeLinecap="round" />
                <path d="M140 108 Q147 111 154 108" fill="none" stroke="#3b1d12" strokeWidth="2.5" strokeLinecap="round" />
              </>
            ) : (
              <>
                <ellipse cx="113" cy="108" rx="6.5" ry="7.2" fill="#ffffff" />
                <circle cx="113.5" cy="108.5" r="3.8" fill="#2c4a6e" />
                <circle cx="113.5" cy="108.5" r="1.9" fill="#0d1117" />
                <circle cx="115" cy="106.8" r="1.2" fill="#ffffff" />

                <ellipse cx="147" cy="108" rx="6.5" ry="7.2" fill="#ffffff" />
                <circle cx="146.5" cy="108.5" r="3.8" fill="#2c4a6e" />
                <circle cx="146.5" cy="108.5" r="1.9" fill="#0d1117" />
                <circle cx="148" cy="106.8" r="1.2" fill="#ffffff" />
              </>
            )}

            {/* Nose */}
            <path d="M130 108 Q133 121 127 125" fill="none" stroke="#c7835c" strokeWidth="2.4" strokeLinecap="round" />

            {/* Mouth (live lip-sync from voiceLevel) */}
            {open > 0.04 ? (
              <g>
                <ellipse cx="130" cy={136 + open * 2.5} rx={mouthWidth * 0.52} ry={mouthHeight * 0.52} fill="#3c0e18" />
                <path
                  d={`M${130 - mouthWidth * 0.42} ${135} Q130 ${136 + open * 2} ${130 + mouthWidth * 0.42} ${135}`}
                  fill="none"
                  stroke="#f8fafc"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </g>
            ) : (
              <path
                d="M119 135 Q130 142 141 135"
                fill="none"
                stroke="#8e4332"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            )}
          </g>
        </svg>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#05070d] via-[#05070d]/70 to-transparent" />
      {addedNote && (
        <p
          role="status"
          className="pointer-events-none absolute bottom-44 left-1/2 z-20 max-w-[88%] -translate-x-1/2 truncate rounded-full border border-emerald-400/35 bg-black/70 px-3 py-1 text-center text-[11px] font-medium text-emerald-300 shadow backdrop-blur-sm"
        >
          {addedNote}
        </p>
      )}
      <p className="pointer-events-none absolute bottom-36 left-1/2 z-20 max-w-[86%] -translate-x-1/2 truncate rounded-full bg-black/45 px-3 py-1 text-center text-xs text-[#f3f6fb]/80 backdrop-blur-sm">
        {caption}
      </p>
    </div>
  );
}
