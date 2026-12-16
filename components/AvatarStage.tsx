"use client";

import { subscribeAvatarLevel } from "@/lib/liveAvatar";
import type { VoiceState } from "@/lib/types";
import { useEffect, useState } from "react";

export function AvatarStage({ state, caption }: { state: VoiceState; caption: string }) {
  const [voiceLevel, setVoiceLevel] = useState(0);

  useEffect(() => subscribeAvatarLevel(setVoiceLevel), []);

  const glow = state === "speaking" ? voiceLevel : 0;

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#05070d]" data-state={state}>
      <div
        className="absolute inset-y-0 left-1/2 aspect-square h-full max-w-full -translate-x-1/2 transition-transform duration-200"
        style={{
          transform: `scale(${
            state === "speaking" ? 1 + glow * 0.035 : state === "listening" ? 1.02 : 1
          })`,
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-[6%] rounded-full transition-all duration-150"
          style={{
            boxShadow:
              state === "speaking"
                ? `0 0 ${28 + glow * 46}px rgba(212,175,122,${0.25 + glow * 0.55})`
                : state === "listening"
                  ? "0 0 32px rgba(52,211,153,0.32)"
                  : state === "thinking"
                    ? "0 0 28px rgba(251,191,36,0.25)"
                    : "none",
          }}
        />
        <video
          src="/avatar/waiter.webm"
          autoPlay
          loop
          muted
          playsInline
          aria-label="AI Garson"
          className="h-full w-full object-cover"
        />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#05070d] to-transparent" />
      <p className="pointer-events-none absolute inset-x-6 bottom-4 text-center text-sm text-[#f3f6fb]/85 drop-shadow md:text-base">
        {caption}
      </p>
    </div>
  );
}
