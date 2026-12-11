"use client";

import { avatarClear, avatarLive, avatarSpeak, waitForAvatar } from "@/lib/liveAvatar";
import { audioBlobToPcm16 } from "@/lib/pcm";
import type { Lang, VoiceState } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};

type SpeechResultEvent = {
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
};

const FEMALE_HINTS: Record<Lang, RegExp> = {
  tr: /\b(emel|yelda|filiz|seda|zehra|melis|aylin|defne|elif|female|woman)\b|google türkçe/i,
  en: /\b(aria|jenny|zira|samantha|victoria|karen|serena|ava|emma|olivia|sonia|libby|female|woman)\b/i,
};

const MALE_HINTS = /\b(tolga|mehmet|ahmet|cem|david|mark|guy|george|daniel|alex|fred|male|man)\b/i;

function pickFemaleVoice(lang: Lang): { voice?: SpeechSynthesisVoice; isFemale: boolean } {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const prefix = lang === "tr" ? "tr" : "en";
  const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  if (matching.length === 0) return { isFemale: false };

  const female = matching.find((v) => FEMALE_HINTS[lang].test(v.name) && !MALE_HINTS.test(v.name));
  if (female) return { voice: female, isFemale: true };

  const nonMale = matching.find((v) => !MALE_HINTS.test(v.name));
  if (nonMale) return { voice: nonMale, isFemale: false };

  return { voice: matching[0], isFemale: false };
}

function prepareSpeechText(raw: string, lang: Lang): string {
  if (lang !== "tr") return raw;
  return raw
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:₺|TL)\b/gi, "$1 lira")
    .replace(/₺/g, "lira")
    .replace(/(\d+)\s*g\b/gi, "$1 gram")
    .replace(/\bCd\./g, "Caddesi")
    .replace(/(\d+)\s*\/\s*(\d+)/g, "$1 bölü $2")
    .replace(/\bwww\.konumagel\.com\b/gi, "konuma gel nokta kom")
    .replace(/@konumagelcafe\b/gi, "konuma gel kafe")
    .replace(/\bCafe\s*&\s*Brunch\b/gi, "Kafe ve Branç")
    .replace(/\bFix\s+men[üu]\b/gi, "fiks menü")
    .replace(/\bcheddar\b/gi, "çedar")
    .replace(/\blatte\b/gi, "latte")
    .replace(/\bpenne\b/gi, "penne")
    .replace(/\s+/g, " ")
    .trim();
}

type LipPose = { open: number; form: number };

function viseme(char: string): LipPose {
  const c = char.toLowerCase();
  if (" \n\t.,!?;:…-—".includes(c)) return { open: 0.02, form: 0 };
  if ("bmp".includes(c)) return { open: 0.05, form: 0 };
  if ("fv".includes(c)) return { open: 0.16, form: 0.25 };
  if ("aâáà".includes(c)) return { open: 0.95, form: 0.05 };
  if ("eéê".includes(c)) return { open: 0.62, form: 0.72 };
  if ("iıíî".includes(c)) return { open: 0.4, form: 1 };
  if ("oóô".includes(c)) return { open: 0.78, form: -0.9 };
  if ("uüúö".includes(c)) return { open: 0.52, form: -1 };
  if ("rlwy".includes(c)) return { open: 0.3, form: 0.15 };
  return { open: 0.18, form: 0 };
}

function poseAt(text: string, index: number): LipPose {
  const chars = Array.from(text);
  const i = Math.max(0, Math.min(chars.length - 1, Math.floor(index)));
  const frac = Math.min(1, Math.max(0, index - i));
  const a = viseme(chars[i] ?? " ");
  const b = viseme(chars[Math.min(chars.length - 1, i + 1)] ?? " ");
  const k = frac * frac * (3 - 2 * frac);
  return { open: a.open + (b.open - a.open) * k, form: a.form + (b.form - a.form) * k };
}

function recognition() {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: new () => Rec;
    webkitSpeechRecognition?: new () => Rec;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

export function useVoice(lang: Lang, onFinal: (text: string) => void) {
  const [phase, setPhase] = useState<VoiceState>("idle");
  const mouthRef = useRef<LipPose>({ open: 0, form: 0 });
  const [interim, setInterim] = useState("");
  const [supported, setSupported] = useState(false);
  const onFinalRef = useRef(onFinal);
  const tokenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recRef = useRef<Rec | null>(null);
  const pulseRef = useRef<number | null>(null);
  const langRef = useRef(lang);

  useEffect(() => {
    onFinalRef.current = onFinal;
  }, [onFinal]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    setSupported(Boolean(recognition()));
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.getVoices();
    const onVoices = () => synth.getVoices();
    synth.addEventListener?.("voiceschanged", onVoices);
    return () => synth.removeEventListener?.("voiceschanged", onVoices);
  }, []);

  const clearPulse = () => {
    if (pulseRef.current) window.clearInterval(pulseRef.current);
    pulseRef.current = null;
  };

  const stopAudio = () => {
    tokenRef.current += 1;
    clearPulse();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    window.speechSynthesis?.cancel();
    if (avatarLive()) avatarClear();
    mouthRef.current = { open: 0, form: 0 };
  };

  const playBlob = (blob: Blob, token: number) =>
    new Promise<void>((resolve) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      const ctx = AudioCtx ? new AudioCtx() : null;
      let frame = 0;
      if (ctx) {
        const source = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.45;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        const wave = new Uint8Array(analyser.fftSize);
        const bins = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (token !== tokenRef.current) return;
          analyser.getByteTimeDomainData(wave);
          let sum = 0;
          for (const value of wave) {
            const sample = (value - 128) / 128;
            sum += sample * sample;
          }
          const rms = Math.sqrt(sum / wave.length);
          const open = Math.max(0, Math.min(1, (rms - 0.012) / 0.07));
          analyser.getByteFrequencyData(bins);
          let weight = 0;
          let moment = 0;
          for (let i = 2; i < bins.length; i += 1) {
            weight += bins[i];
            moment += bins[i] * i;
          }
          const binHz = (ctx.sampleRate || 48000) / analyser.fftSize;
          const centroid = weight > 8 ? (moment / weight) * binHz : 1400;
          const form = centroid > 2200 ? 0.85 : centroid < 1100 ? -0.75 : (centroid - 1650) / 900;
          mouthRef.current = { open, form: Math.max(-1, Math.min(1, form)) };
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      } else {
        pulseRef.current = window.setInterval(() => {
          mouthRef.current = mouthRef.current.open > 0.45 ? { open: 0.12, form: 0.2 } : { open: 0.8, form: 0 };
        }, 110);
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearInterval(watch);
        cancelAnimationFrame(frame);
        clearPulse();
        URL.revokeObjectURL(url);
        void ctx?.close();
        resolve();
      };
      const watch = window.setInterval(() => {
        if (token !== tokenRef.current) {
          audio.pause();
          finish();
        }
      }, 80);
      audio.onended = finish;
      audio.onerror = finish;
      void audio.play().catch(finish);
    });

  const speakBrowser = (text: string, token: number) =>
    new Promise<void>((resolve) => {
      if (!window.speechSynthesis) {
        resolve();
        return;
      }
      const spoken = prepareSpeechText(text, langRef.current);
      const utterance = new SpeechSynthesisUtterance(spoken);
      const code = langRef.current === "tr" ? "tr" : "en";
      utterance.lang = code === "tr" ? "tr-TR" : "en-US";
      const { voice, isFemale } = pickFemaleVoice(langRef.current);
      if (voice) utterance.voice = voice;
      utterance.pitch = isFemale ? 1.02 : 1.14;
      utterance.rate = code === "tr" ? 0.96 : 0.98;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        clearPulse();
        resolve();
      };
      const timer = window.setTimeout(() => {
        window.speechSynthesis.cancel();
        finish();
      }, Math.min(14000, 900 + text.length * 48));
      const perChar = 74 / utterance.rate;
      const started = performance.now();
      let boundary = { index: 0, at: started };
      utterance.onboundary = (event) => {
        if (token !== tokenRef.current || event.charIndex == null) return;
        boundary = { index: event.charIndex, at: performance.now() };
      };
      pulseRef.current = window.setInterval(() => {
        if (token !== tokenRef.current) {
          finish();
          return;
        }
        const index = boundary.index + (performance.now() - boundary.at) / perChar;
        mouthRef.current = poseAt(spoken, index);
      }, 32);
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    });

  const speak = async (text: string) => {
    stopAudio();
    const token = tokenRef.current;
    setPhase("speaking");
    setInterim("");
    const prepared = prepareSpeechText(text, langRef.current);
    const live = await waitForAvatar();
    if (token !== tokenRef.current) return;
    const played = await (async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: prepared, lang: langRef.current }),
          signal: controller.signal,
        });
        const type = response.headers.get("content-type") ?? "";
        if (!response.ok || !type.includes("audio") || token !== tokenRef.current) return false;
        const blob = await response.blob();
        if (live) {
          const pcm = await audioBlobToPcm16(blob);
          if (token !== tokenRef.current) return false;
          await avatarSpeak(pcm);
          return true;
        }
        await playBlob(blob, token);
        return true;
      } finally {
        window.clearTimeout(timeout);
      }
    })().catch(() => false);

    if (!played && token === tokenRef.current) {
      await speakBrowser(text, token);
    }
    if (token === tokenRef.current) {
      mouthRef.current = { open: 0, form: 0 };
      setPhase("idle");
    }
  };

  const stop = () => {
    recRef.current?.abort();
    recRef.current = null;
    stopAudio();
    setInterim("");
    setPhase("idle");
  };

  const toggleListen = () => {
    if (phase === "listening") {
      recRef.current?.stop();
      setPhase("idle");
      return;
    }
    stopAudio();
    const rec = recognition();
    if (!rec) {
      setSupported(false);
      setPhase("idle");
      return;
    }
    rec.lang = langRef.current === "tr" ? "tr-TR" : "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (event) => {
      let finalText = "";
      let live = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText += result[0].transcript;
        else live += result[0].transcript;
      }
      setInterim((live || finalText).trim());
      if (finalText.trim()) {
        setPhase("thinking");
        onFinalRef.current(finalText.trim());
      }
    };
    rec.onerror = () => setPhase("idle");
    rec.onend = () => {
      setPhase((current) => (current === "listening" ? "idle" : current));
    };
    recRef.current = rec;
    setPhase("listening");
    rec.start();
  };

  return { phase, setPhase, mouthRef, interim, supported, speak, stop, toggleListen };
}
