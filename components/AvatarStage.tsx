"use client";

import { bindAvatar, openAvatarAttempt, subscribeAvatarLevel } from "@/lib/liveAvatar";
import type { VoiceState } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

const MAX_RETRIES = 5;

export function AvatarStage({ state, caption }: { state: VoiceState; caption: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [live, setLive] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [voiceLevel, setVoiceLevel] = useState(0);

  useEffect(() => subscribeAvatarLevel(setVoiceLevel), []);

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video || !audio) return;

    let stopped = false;
    let retryTimer: number | null = null;
    let retries = 0;
    let finishSpeech: (() => void) | null = null;
    const clientRef: { current: import("simli-client").SimliClient | null } = { current: null };

    const prime = () => {
      void audio.play().catch(() => undefined);
    };
    window.addEventListener("pointerdown", prime);

    const scheduleReconnect = (reason: string) => {
      if (stopped || retryTimer !== null) return;
      if (retries >= MAX_RETRIES) {
        setStatusNote(reason);
        return;
      }
      const delay = Math.min(15000, 2000 * 2 ** retries);
      retries += 1;
      setStatusNote(`${reason} Retrying...`);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!stopped) void connect();
      }, delay);
    };

    const connect = async () => {
      if (stopped) return;
      const attempt = openAvatarAttempt();

      let data: {
        configured?: boolean;
        error?: string;
        session_token?: string;
        iceServers?: RTCIceServer[];
      };

      try {
        const response = await fetch("/api/simli-token", { method: "POST" });
        data = (await response.json()) as typeof data;
      } catch {
        bindAvatar(attempt, null);
        scheduleReconnect("Avatar service unreachable.");
        return;
      }

      if (stopped) return;

      if (data.configured === false) {
        bindAvatar(attempt, null);
        setLive(false);
        setStatusNote(data.error || "Simli not configured (local avatar active).");
        return;
      }

      if (!data.session_token) {
        bindAvatar(attempt, null);
        setLive(false);
        if (data.error?.includes("(402)")) {
          setStatusNote(null);
          return;
        }
        scheduleReconnect(data.error || "Avatar token unavailable.");
        return;
      }

      const { SimliClient, LogLevel } = await import("simli-client");
      if (stopped) return;
      const ice = data.iceServers?.length ? data.iceServers : null;
      const client = new SimliClient(data.session_token, video, audio, ice, LogLevel.ERROR, ice ? "p2p" : "livekit");
      clientRef.current = client;

      client.on("start", () => {
        if (stopped) return;
        retries = 0;
        setLive(true);
        setStatusNote(null);
        void audio.play().catch(() => undefined);
      });

      client.on("stop", () => {
        if (stopped) return;
        setLive(false);
        finishSpeech?.();
        bindAvatar(attempt, null);
        clientRef.current = null;
        scheduleReconnect("Avatar disconnected.");
      });

      try {
        await client.start();
      } catch {
        bindAvatar(attempt, null);
        setLive(false);
        clientRef.current = null;
        scheduleReconnect("Avatar connection failed.");
        return;
      }
      if (stopped) {
        await client.stop();
        return;
      }

      bindAvatar(attempt, {
        clear: () => {
          client.ClearBuffer();
          finishSpeech?.();
        },
        push: (pcm) => {
          for (let offset = 0; offset < pcm.length; offset += 6000) {
            client.sendAudioData(pcm.subarray(offset, offset + 6000));
          }
        },
        speak: (pcm) =>
          new Promise<void>((resolve) => {
            let started = false;
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              finishSpeech = null;
              client.off("speaking", onSpeaking);
              client.off("silent", onSilent);
              window.clearTimeout(timer);
              resolve();
            };
            const onSpeaking = () => {
              started = true;
            };
            const onSilent = () => {
              if (started) finish();
            };
            finishSpeech = finish;
            client.on("speaking", onSpeaking);
            client.on("silent", onSilent);
            const seconds = pcm.byteLength / 2 / 16000;
            const timer = window.setTimeout(finish, Math.min(22000, seconds * 1000 + 1600));
            for (let offset = 0; offset < pcm.length; offset += 6000) {
              client.sendAudioData(pcm.subarray(offset, offset + 6000));
            }
          }),
      });
    };

    void connect();

    return () => {
      stopped = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      window.removeEventListener("pointerdown", prime);
      const cleanupAttempt = openAvatarAttempt();
      bindAvatar(cleanupAttempt, null);
      finishSpeech?.();
      void clientRef.current?.stop();
      clientRef.current = null;
    };
  }, []);

  const glow = !live && state === "speaking" ? voiceLevel : 0;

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
        {!live && (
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
        )}
        <video
          src="/avatar/waiter.webm"
          autoPlay
          loop
          muted
          playsInline
          aria-hidden={live}
          className={`h-full w-full object-cover ${live ? "invisible" : ""}`}
        />
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="AI Garson"
          className={`absolute inset-0 h-full w-full object-cover ${live ? "" : "invisible"}`}
        />
      </div>
      <audio ref={audioRef} autoPlay />
      {statusNote && (
        <div
          role="status"
          className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-white/15 bg-black/55 px-3 py-1 text-[11px] text-[#f3f6fb]/75 backdrop-blur-sm"
        >
          {statusNote}
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#05070d] to-transparent" />
      <p className="pointer-events-none absolute inset-x-6 bottom-4 text-center text-sm text-[#f3f6fb]/85 drop-shadow md:text-base">
        {caption}
      </p>
    </div>
  );
}
