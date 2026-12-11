"use client";

import { bindAvatar, openAvatarAttempt } from "@/lib/liveAvatar";
import type { VoiceState } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

export function AvatarStage({ state, caption }: { state: VoiceState; caption: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video || !audio) return;

    let stopped = false;
    let finishSpeech: (() => void) | null = null;
    const clientRef: { current: import("simli-client").SimliClient | null } = { current: null };

    const prime = () => {
      void audio.play().catch(() => undefined);
    };
    window.addEventListener("pointerdown", prime);

    const attempt = openAvatarAttempt();

    const connect = async () => {
      const response = await fetch("/api/simli-token", { method: "POST" });
      const data = (await response.json()) as {
        configured?: boolean;
        session_token?: string;
        iceServers?: RTCIceServer[];
      };
      if (stopped || !data.session_token) {
        bindAvatar(attempt, null);
        return;
      }

      const { SimliClient, LogLevel } = await import("simli-client");
      if (stopped) return;
      const ice = data.iceServers?.length ? data.iceServers : null;
      const client = new SimliClient(data.session_token, video, audio, ice, LogLevel.ERROR, ice ? "p2p" : "livekit");
      clientRef.current = client;
      client.on("start", () => {
        if (!stopped) setLive(true);
      });
      client.on("stop", () => {
        if (!stopped) setLive(false);
      });

      try {
        await client.start();
      } catch {
        bindAvatar(attempt, null);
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
      window.removeEventListener("pointerdown", prime);
      bindAvatar(attempt, null);
      finishSpeech?.();
      void clientRef.current?.stop();
    };
  }, []);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#05070d]" data-state={state}>
      <div className="absolute inset-y-0 left-1/2 aspect-square h-full max-w-full -translate-x-1/2">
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
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#05070d] to-transparent" />
      <p className="pointer-events-none absolute inset-x-6 bottom-4 text-center text-sm text-[#f3f6fb]/85 drop-shadow md:text-base">
        {caption}
      </p>
    </div>
  );
}
