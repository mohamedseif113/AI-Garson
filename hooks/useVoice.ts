"use client";

import { avatarClear, avatarLive, avatarSetMuted, avatarSpeak, waitForAvatar } from "@/lib/liveAvatar";
import { openLiveTalk, type LiveAction, type Talk } from "@/lib/liveTalk";
import { audioBlobToPcm16 } from "@/lib/pcm";
import type { Lang, VoiceState } from "@/lib/types";
import { commandAfterWake } from "@/lib/wakeWord";
import { useEffect, useRef, useState } from "react";

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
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

type SpeechCtor = {
  new (): Rec;
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (options: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
};

function speechCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function recognition() {
  const Ctor = speechCtor();
  return Ctor ? new Ctor() : null;
}

async function chromeLocalReady(langCode: string) {
  const Ctor = speechCtor();
  if (!Ctor?.available) return false;
  try {
    const status = await Ctor.available({ langs: [langCode], processLocally: true });
    if (status === "available") return true;
    if ((status === "downloadable" || status === "downloading") && Ctor.install) {
      return await Ctor.install({ langs: [langCode], processLocally: true });
    }
  } catch {
    return false;
  }
  return false;
}

export type VoiceSide = {
  cart: () => string;
  onAction: (action: LiveAction) => string;
  onSubmitOrder: (note?: string) => Promise<string>;
  onHighlight: (ids: string[]) => void;
  onHeard: (text: string) => void;
  onSaid: (text: string) => void;
};

export function useVoice(lang: Lang, onFinal: (text: string) => void, side?: VoiceSide) {
  const [phase, setPhase] = useState<VoiceState>("idle");
  const mouthRef = useRef<LipPose>({ open: 0, form: 0 });
  const [interim, setInterim] = useState("");
  const [supported, setSupported] = useState(false);
  const onFinalRef = useRef(onFinal);
  const sideRef = useRef(side);
  const liveRef = useRef<Talk | null>(null);
  const tokenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recRef = useRef<Rec | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const listenGen = useRef(0);
  const pulseRef = useRef<number | null>(null);
  const langRef = useRef(lang);
  const wakeArmed = useRef(false);
  const booting = useRef(false);
  const conversationUntil = useRef(0);
  const flushTimer = useRef<number | null>(null);
  const pendingText = useRef("");
  const localMode = useRef(false);
  const [needsTap, setNeedsTap] = useState(true);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);

  useEffect(() => {
    onFinalRef.current = onFinal;
  }, [onFinal]);

  useEffect(() => {
    sideRef.current = side;
  }, [side]);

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
    new Promise<boolean>((resolve) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      const ctx = AudioCtx ? new AudioCtx() : null;
      let frame = 0;
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearInterval(watch);
        cancelAnimationFrame(frame);
        clearPulse();
        URL.revokeObjectURL(url);
        void ctx?.close();
        resolve(ok);
      };
      const watch = window.setInterval(() => {
        if (token !== tokenRef.current) {
          audio.pause();
          finish(false);
        }
      }, 80);
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      const pulse = () => {
        pulseRef.current = window.setInterval(() => {
          mouthRef.current = mouthRef.current.open > 0.45 ? { open: 0.12, form: 0.2 } : { open: 0.8, form: 0 };
        }, 110);
      };
      const wire = (live: AudioContext) => {
        const source = live.createMediaElementSource(audio);
        const analyser = live.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.45;
        source.connect(analyser);
        analyser.connect(live.destination);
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
          const binHz = (live.sampleRate || 48000) / analyser.fftSize;
          const centroid = weight > 8 ? (moment / weight) * binHz : 1400;
          const form = centroid > 2200 ? 0.85 : centroid < 1100 ? -0.75 : (centroid - 1650) / 900;
          mouthRef.current = { open, form: Math.max(-1, Math.min(1, form)) };
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      };
      void (async () => {
        if (ctx?.state === "suspended") await ctx.resume().catch(() => undefined);
        if (token !== tokenRef.current) {
          finish(false);
          return;
        }
        if (ctx?.state === "running") wire(ctx);
        else pulse();
        try {
          await audio.play();
        } catch {
          finish(false);
        }
      })();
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
      const chromeKeepAlive = window.setInterval(() => {
        if (token !== tokenRef.current || !window.speechSynthesis.speaking) return;
        window.speechSynthesis.pause();
        window.speechSynthesis.resume();
      }, 8000);
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearInterval(chromeKeepAlive);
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
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    });

  const hushMic = () => {
    if (flushTimer.current) window.clearTimeout(flushTimer.current);
    flushTimer.current = null;
    pendingText.current = "";
    listenGen.current += 1;
    recRef.current?.abort();
    recRef.current = null;
  };

  const openEars = () => {
    if (!wakeArmed.current) return;
    const session = listenGen.current + 1;
    listenGen.current = session;
    setPhase(Date.now() < conversationUntil.current ? "listening" : "standby");
    if (Date.now() < conversationUntil.current) {
      const wait = conversationUntil.current - Date.now();
      window.setTimeout(() => {
        if (session === listenGen.current && Date.now() >= conversationUntil.current) setPhase("standby");
      }, wait);
    }
    const rec = recognition();
    if (!rec) {
      window.setTimeout(() => {
        if (session === listenGen.current) openEars();
      }, 1000);
      return;
    }
    try {
      recRef.current?.abort();
    } catch {
      /* The previous recognizer already ended. */
    }
    recRef.current = null;
    rec.lang = langRef.current === "tr" ? "tr-TR" : "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    if (localMode.current) rec.processLocally = true;
    const schedule = (text: string) => {
      const inTalk = Date.now() < conversationUntil.current;
      const rest = inTalk ? text.trim() : commandAfterWake(text);
      if (rest == null) return;
      pendingText.current = rest || "garson";
      setInterim(rest || (langRef.current === "tr" ? "Garson" : "Waiter"));
      setPhase("listening");
      if (flushTimer.current) window.clearTimeout(flushTimer.current);
      flushTimer.current = window.setTimeout(() => {
        if (session !== listenGen.current) return;
        const heard = pendingText.current.trim();
        pendingText.current = "";
        if (!heard) return;
        conversationUntil.current = Date.now() + 20000;
        hushMic();
        setInterim("");
        setPhase("thinking");
        void (async () => {
          const hooks = sideRef.current;
          if (hooks && !liveRef.current) {
            try {
              const talk = await openLiveTalk(
                heard,
                langRef.current,
                {
                  cart: hooks.cart,
                  onPhase: setPhase,
                  onHeard: hooks.onHeard,
                  onSaid: hooks.onSaid,
                  onAction: hooks.onAction,
                  onSubmitOrder: hooks.onSubmitOrder,
                  onHighlight: hooks.onHighlight,
                  onIdle: () => {
                    liveRef.current = null;
                    if (wakeArmed.current) openEars();
                  },
                },
                { micMuted: micMutedRef.current, speakerMuted: speakerMutedRef.current },
              );
              if (talk) {
                liveRef.current = talk;
                hooks.onHeard(heard);
                return;
              }
            } catch {
              liveRef.current = null;
            }
          }
          onFinalRef.current(heard);
        })();
      }, 1100);
    };
    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const text = last?.[0]?.transcript?.trim() ?? "";
      if (text) schedule(text);
    };
    rec.onerror = (event) => {
      const codeName = event.error ?? "";
      if (codeName === "aborted" || codeName === "no-speech" || session !== listenGen.current) return;
      if (!localMode.current && (codeName === "network" || codeName === "service-not-allowed")) {
        const code = langRef.current === "tr" ? "tr-TR" : "en-US";
        void chromeLocalReady(code).then((ready) => {
          if (ready) localMode.current = true;
          if (session === listenGen.current) openEars();
        });
      }
    };
    rec.onend = () => {
      if (session !== listenGen.current || !wakeArmed.current) return;
      window.setTimeout(() => {
        if (session !== listenGen.current || !wakeArmed.current) return;
        openEars();
      }, 280);
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch {
      window.setTimeout(() => {
        if (session === listenGen.current) openEars();
      }, 800);
    }
  };

  const arm = async () => {
    if (wakeArmed.current || booting.current) return;
    booting.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      await new Promise((resolve) => window.setTimeout(resolve, 120));
      setNeedsTap(false);
      wakeArmed.current = true;
      localMode.current = await chromeLocalReady(langRef.current === "tr" ? "tr-TR" : "en-US");

      const hooks = sideRef.current;
      if (hooks && !liveRef.current) {
        setPhase("thinking");
        const greeting =
          langRef.current === "tr"
            ? "Merhaba, masaya yeni oturdum. Beni kısaca karşılayıp bir yemek öner."
            : "Hello, I just sat at the table. Greet me briefly and recommend one dish.";
        try {
          const talk = await openLiveTalk(
            greeting,
            langRef.current,
            {
              cart: hooks.cart,
              onPhase: setPhase,
              onHeard: hooks.onHeard,
              onSaid: hooks.onSaid,
              onAction: hooks.onAction,
              onSubmitOrder: hooks.onSubmitOrder,
              onHighlight: hooks.onHighlight,
              onIdle: () => {
                liveRef.current = null;
                if (wakeArmed.current) openEars();
              },
            },
            { micMuted: micMutedRef.current, speakerMuted: speakerMutedRef.current },
          );
          if (talk) {
            liveRef.current = talk;
            return;
          }
        } catch {
          liveRef.current = null;
        }
      }

      openEars();
    } catch {
      setNeedsTap(true);
    } finally {
      booting.current = false;
    }
  };

  const speak = async (text: string) => {
    liveRef.current?.close();
    liveRef.current = null;
    stopAudio();
    hushMic();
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
        return playBlob(blob, token);
      } finally {
        window.clearTimeout(timeout);
      }
    })().catch(() => false);

    if (!played && token === tokenRef.current) {
      await speakBrowser(text, token);
    }
    if (token === tokenRef.current) {
      mouthRef.current = { open: 0, form: 0 };
      if (wakeArmed.current) {
        conversationUntil.current = Date.now() + 18000;
        window.setTimeout(() => {
          if (token === tokenRef.current) openEars();
        }, 450);
      } else setPhase("idle");
    }
  };

  const stop = () => {
    liveRef.current?.close();
    liveRef.current = null;
    listenGen.current += 1;
    recRef.current?.abort();
    recRef.current = null;
    if (recorderRef.current && recorderRef.current.state === "recording") recorderRef.current.stop();
    recorderRef.current = null;
    stopAudio();
    setInterim("");
    setPhase("idle");
  };

  const transcribeFromMic = async (session: number) => {
    if (session !== listenGen.current) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (session === listenGen.current) setPhase("idle");
      return;
    }
    if (session !== listenGen.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    const recorded = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
      };
    });
    recorderRef.current = recorder;
    setPhase("listening");
    recorder.start();
    const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const ctx = AudioCtx ? new AudioCtx() : null;
    if (ctx?.state === "suspended") await ctx.resume().catch(() => undefined);
    const analyser = ctx?.createAnalyser();
    if (ctx && analyser) {
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
    }
    const data = new Uint8Array(analyser?.fftSize ?? 0);
    const startedAt = performance.now();
    let spoke = false;
    let quietSince = 0;
    await new Promise<void>((resolve) => {
      const timer = window.setInterval(() => {
        const stopped = session !== listenGen.current || recorder.state !== "recording";
        if (stopped) {
          window.clearInterval(timer);
          resolve();
          return;
        }
        if (analyser) {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const value of data) {
            const sample = (value - 128) / 128;
            sum += sample * sample;
          }
          const rms = Math.sqrt(sum / data.length);
          if (rms > 0.02) {
            spoke = true;
            quietSince = 0;
          } else if (spoke) {
            if (!quietSince) quietSince = performance.now();
            if (performance.now() - quietSince > 1200) {
              window.clearInterval(timer);
              resolve();
              return;
            }
          }
        }
        if (performance.now() - startedAt > 8000) {
          window.clearInterval(timer);
          resolve();
        }
      }, 80);
    });
    void ctx?.close();
    if (recorder.state === "recording") recorder.stop();
    const blob = await recorded;
    recorderRef.current = null;
    if (session !== listenGen.current || blob.size < 800) {
      if (session === listenGen.current) setPhase("idle");
      return;
    }
    setPhase("thinking");
    try {
      const body = new FormData();
      body.append("audio", blob, "speech.webm");
      body.append("lang", langRef.current);
      const response = await fetch("/api/stt", { method: "POST", body });
      const payload = (await response.json()) as { configured?: boolean; text?: string };
      if (session !== listenGen.current) return;
      const text = payload.text?.trim();
      if (payload.configured && text) onFinalRef.current(text);
      else setPhase("idle");
    } catch {
      if (session === listenGen.current) setPhase("idle");
    }
  };

  const beginRecognition = (session: number, local: boolean) => {
    const rec = recognition();
    if (!rec) return false;
    const code = langRef.current === "tr" ? "tr-TR" : "en-US";
    rec.lang = code;
    rec.continuous = false;
    rec.interimResults = true;
    if (local) rec.processLocally = true;
    let heard = "";
    let sent = false;
    let failedOver = false;
    const deliver = (text: string) => {
      const clean = text.trim();
      if (!clean || sent || session !== listenGen.current) return;
      sent = true;
      setInterim(clean);
      setPhase("thinking");
      onFinalRef.current(clean);
    };
    rec.onresult = (event) => {
      let finalText = "";
      let live = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText += result[0].transcript;
        else live += result[0].transcript;
      }
      heard = `${finalText} ${live}`.replace(/\s+/g, " ").trim();
      setInterim(heard);
      if (finalText.trim()) deliver(finalText);
    };
    rec.onerror = (event) => {
      const codeName = event.error ?? "";
      if (codeName === "aborted" || codeName === "no-speech" || session !== listenGen.current || failedOver) return;
      const cloudDown = codeName === "network" || codeName === "service-not-allowed";
      if (!cloudDown) return;
      failedOver = true;
      void (async () => {
        if (!local) {
          const ready = await chromeLocalReady(code);
          if (session !== listenGen.current) return;
          if (ready && beginRecognition(session, true)) return;
        }
        await transcribeFromMic(session);
      })();
    };
    rec.onend = () => {
      if (session !== listenGen.current || failedOver) return;
      if (!sent && heard) deliver(heard);
      else setPhase((current) => (current === "listening" ? "idle" : current));
    };
    recRef.current = rec;
    setPhase("listening");
    try {
      rec.start();
      return true;
    } catch {
      return false;
    }
  };

  const toggleListen = () => {
    if (phase === "listening") {
      if (recorderRef.current?.state === "recording") {
        recorderRef.current.stop();
        return;
      }
      recRef.current?.stop();
      return;
    }
    stopAudio();
    const session = listenGen.current + 1;
    listenGen.current = session;
    setPhase("listening");
    const code = langRef.current === "tr" ? "tr-TR" : "en-US";
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      } catch {
        if (session === listenGen.current) setPhase("idle");
        return;
      }
      if (session !== listenGen.current) return;
      const local = await chromeLocalReady(code);
      if (session !== listenGen.current) return;
      if (beginRecognition(session, local)) return;
      setSupported(Boolean(recognition()) || typeof MediaRecorder !== "undefined");
      await transcribeFromMic(session);
    })();
  };

  const toggleMicMute = () => {
    const next = !micMutedRef.current;
    micMutedRef.current = next;
    setMicMuted(next);
    liveRef.current?.setMicMuted(next);
  };

  const toggleSpeakerMute = () => {
    const next = !speakerMutedRef.current;
    speakerMutedRef.current = next;
    setSpeakerMuted(next);
    liveRef.current?.setSpeakerMuted(next);
    avatarSetMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
  };

  const endConversation = () => {
    wakeArmed.current = false;
    stop();
    setNeedsTap(true);
  };

  return {
    phase,
    setPhase,
    mouthRef,
    interim,
    supported,
    needsTap,
    micMuted,
    speakerMuted,
    arm,
    speak,
    stop,
    toggleListen,
    toggleMicMute,
    toggleSpeakerMute,
    endConversation,
  };
}
