"use client";

import { openLiveTalk, type LiveAction, type Talk } from "@/lib/liveTalk";
import type { Lang, VoiceState } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

export type VoiceSide = {
  cart: () => string;
  onAction: (action: LiveAction) => string;
  onSubmitOrder?: () => Promise<string>;
  onOpenMenu?: (category?: string) => void;
  onHighlight: (ids: string[]) => void;
  onHeard: (text: string) => void;
  onSaid: (text: string) => void;
};

export function useVoice(lang: Lang, side: VoiceSide) {
  const [phase, setPhase] = useState<VoiceState>("idle");
  const [needsTap, setNeedsTap] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sideRef = useRef(side);
  const langRef = useRef(lang);
  const liveRef = useRef<Talk | null>(null);
  const booting = useRef(false);

  useEffect(() => {
    sideRef.current = side;
  }, [side]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    return () => {
      liveRef.current?.close();
      liveRef.current = null;
    };
  }, []);

  const stop = () => {
    liveRef.current?.close();
    liveRef.current = null;
    setPhase("idle");
    setNeedsTap(true);
  };

  const arm = async () => {
    if (booting.current || liveRef.current) return;
    booting.current = true;
    setError(null);
    setPhase("thinking");

    try {
      await fetch("/api/session", { method: "POST" }).catch(() => undefined);
      const hooks = sideRef.current;
      const greeting =
        langRef.current === "tr"
          ? "Merhaba, masaya yeni oturdum. Sadece kısaca selam ver ve nasıl yardımcı olabileceğini sor; yemek önerme."
          : "Hello, I just sat at the table. Just greet me briefly and ask how you can help; do not suggest any dish.";

      const talk = await openLiveTalk(greeting, langRef.current, {
        cart: hooks.cart,
        onPhase: setPhase,
        onHeard: hooks.onHeard,
        onSaid: hooks.onSaid,
        onAction: hooks.onAction,
        onSubmitOrder: hooks.onSubmitOrder,
        onOpenMenu: hooks.onOpenMenu,
        onHighlight: hooks.onHighlight,
        onError: (reason) => setError(reason),
        onIdle: () => {
          liveRef.current = null;
          setPhase("idle");
          setNeedsTap(true);
        },
      });

      if (talk) {
        liveRef.current = talk;
        setNeedsTap(false);
      } else {
        setPhase("idle");
        setNeedsTap(true);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Microphone or Gemini Live failed.";
      setError(reason);
      setPhase("idle");
      setNeedsTap(true);
    } finally {
      booting.current = false;
    }
  };

  const sendText = (text: string) => {
    if (!text.trim()) return;
    if (liveRef.current) {
      sideRef.current.onHeard(text);
      liveRef.current.sendText(text);
    } else {
      setError(langRef.current === "tr" ? "Önce konuşmayı başlatın." : "Tap to start the conversation first.");
    }
  };

  return {
    phase,
    needsTap,
    error,
    clearError: () => setError(null),
    arm,
    stop,
    sendText,
  };
}
