import { GoogleGenAI, type LiveServerMessage, type Session } from "@google/genai";
import { setAvatarLevel } from "./liveAvatar";
import type { Lang } from "./types";

export type LiveAction = {
  op: "add" | "set_qty" | "remove" | "clear";
  itemId?: string;
  quantity?: number;
  sizeId?: string;
  extraIds?: string[];
  note?: string;
};

export type LiveHandlers = {
  cart: () => string;
  onPhase: (phase: "listening" | "thinking" | "speaking") => void;
  onHeard: (text: string) => void;
  onSaid: (text: string) => void;
  onAction: (action: LiveAction) => string;
  onSubmitOrder?: () => Promise<string>;
  onOpenMenu?: (category?: string) => void;
  onHighlight: (ids: string[]) => void;
  onError?: (reason: string) => void;
  onIdle: () => void;
};

export type Talk = {
  close: () => void;
  sendText: (text: string) => void;
};

const SILENCE_TIMEOUT_MS = 45_000;

function encodePcm16Base64(samples: Float32Array, inputRate: number): string {
  const targetRate = 16000;
  const outLen = Math.max(1, Math.floor((samples.length * targetRate) / inputRate));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const pos = (i * inputRate) / targetRate;
    const left = Math.floor(pos);
    const right = Math.min(samples.length - 1, left + 1);
    const sample = samples[left] + (samples[right] - samples[left]) * (pos - left);
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(out.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeBase64Pcm24(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) bytes[i] = binary.charCodeAt(i);
  const view = new Int16Array(bytes.buffer);
  const floats = new Float32Array(view.length);
  for (let i = 0; i < view.length; i += 1) {
    floats[i] = view[i] / 32768;
  }
  return floats;
}

export async function openLiveTalk(opening: string, lang: Lang, handlers: LiveHandlers): Promise<Talk | null> {
  const tokenResponse = await fetch("/api/gemini-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lang }),
  });
  const tokenData = (await tokenResponse.json().catch(() => ({}))) as {
    configured?: boolean;
    token?: string;
    model?: string;
    error?: string;
  };
  if (!tokenResponse.ok || !tokenData.configured || !tokenData.token || !tokenData.model) {
    const reason = tokenData.error || `Gemini token error (${tokenResponse.status}).`;
    console.error("[Gemini Live]", reason);
    handlers.onError?.(reason);
    return null;
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const playCtx = new AudioCtx({ sampleRate: 24000 });
  if (playCtx.state === "suspended") await playCtx.resume().catch(() => undefined);

  const micCtx = new AudioCtx();
  if (micCtx.state === "suspended") await micCtx.resume().catch(() => undefined);

  let closed = false;
  let session: Session | null = null;
  let nextPlayTime = 0;
  let lastActivity = Date.now();
  let heardBuffer = "";
  let saidBuffer = "";
  const activeSources = new Set<AudioBufferSourceNode>();
  const completedCalls = new Set<string>();

  const stopPlayback = () => {
    for (const src of activeSources) {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    }
    activeSources.clear();
    nextPlayTime = 0;
    setAvatarLevel(0);
  };

  const micSource = micCtx.createMediaStreamSource(stream);
  const processor = micCtx.createScriptProcessor(2048, 1, 1);
  const silence = micCtx.createGain();
  silence.gain.value = 0;

  let silenceTimer: number | null = null;

  const cleanup = () => {
    if (silenceTimer !== null) window.clearInterval(silenceTimer);
    stopPlayback();
    processor.disconnect();
    micSource.disconnect();
    silence.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void micCtx.close();
    void playCtx.close();
    try {
      session?.close();
    } catch {
      /* ignore */
    }
    session = null;
  };

  const finish = (notify: boolean) => {
    if (closed) return;
    closed = true;
    cleanup();
    if (notify) handlers.onIdle();
  };

  silenceTimer = window.setInterval(() => {
    if (closed) return;
    if (activeSources.size === 0 && Date.now() - lastActivity >= SILENCE_TIMEOUT_MS) {
      finish(true);
    }
  }, 2000);

  const playPcmChunk = (base64: string) => {
    if (closed) return;
    const floats = decodeBase64Pcm24(base64);
    if (!floats.length) return;

    let sum = 0;
    for (let i = 0; i < floats.length; i += 4) sum += floats[i] * floats[i];
    const rms = Math.sqrt(sum / Math.max(1, Math.ceil(floats.length / 4)));
    setAvatarLevel(Math.min(1, Math.max(0.08, (rms - 0.005) / 0.14)));

    const buffer = playCtx.createBuffer(1, floats.length, 24000);
    buffer.getChannelData(0).set(floats);
    const src = playCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(playCtx.destination);

    const now = playCtx.currentTime;
    if (nextPlayTime < now) nextPlayTime = now;
    src.start(nextPlayTime);
    nextPlayTime += buffer.duration;
    activeSources.add(src);
    handlers.onPhase("speaking");

    src.onended = () => {
      activeSources.delete(src);
      if (activeSources.size === 0 && !closed) {
        setAvatarLevel(0);
        lastActivity = Date.now();
        handlers.onPhase("listening");
      }
    };
  };

  const handleMessage = async (msg: LiveServerMessage) => {
    if (closed) return;
    const sc = msg.serverContent;
    if (sc?.interrupted) {
      stopPlayback();
      lastActivity = Date.now();
      handlers.onPhase("listening");
    }

    if (sc?.inputTranscription?.text) {
      lastActivity = Date.now();
      heardBuffer += sc.inputTranscription.text;
    }

    if (sc?.outputTranscription?.text) {
      lastActivity = Date.now();
      saidBuffer += sc.outputTranscription.text;
    }

    if (sc?.modelTurn?.parts) {
      lastActivity = Date.now();
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData?.data) {
          playPcmChunk(part.inlineData.data);
        }
      }
    }

    if (sc?.turnComplete) {
      if (heardBuffer.trim()) {
        handlers.onHeard(heardBuffer.trim());
        heardBuffer = "";
      }
      if (saidBuffer.trim()) {
        handlers.onSaid(saidBuffer.trim());
        saidBuffer = "";
      }
      lastActivity = Date.now();
      if (activeSources.size === 0) handlers.onPhase("listening");
    }

    if (msg.toolCall?.functionCalls?.length && session) {
      handlers.onPhase("thinking");
      const functionResponses = [];
      for (const fc of msg.toolCall.functionCalls) {
        const callId = fc.id ?? `${fc.name}-${Date.now()}`;
        if (completedCalls.has(callId)) continue;
        completedCalls.add(callId);
        const args = (fc.args ?? {}) as {
          op?: string;
          itemId?: string;
          quantity?: number;
          sizeId?: string;
          extraIds?: string[];
          note?: string;
          itemIds?: string[];
          category?: string;
          confirmed?: boolean;
        };
        let result = "ok";
        if (fc.name === "get_cart") {
          result = handlers.cart();
        } else if (fc.name === "open_menu") {
          handlers.onOpenMenu?.(args.category);
          result = "Full menu opened on screen.";
        } else if (fc.name === "show_items") {
          handlers.onHighlight((args.itemIds ?? []).filter((id) => typeof id === "string"));
        } else if (
          fc.name === "update_order" &&
          (args.op === "add" || args.op === "set_qty" || args.op === "remove" || args.op === "clear")
        ) {
          result = handlers.onAction({
            op: args.op,
            itemId: args.itemId,
            quantity: args.quantity,
            sizeId: args.sizeId,
            extraIds: args.extraIds,
            note: args.note,
          });
          if (args.itemId) handlers.onHighlight([args.itemId]);
        } else if (fc.name === "submit_order") {
          if (!args.confirmed) {
            result = "Ask the guest for a clear yes before submitting.";
          } else {
            result = handlers.onSubmitOrder ? await handlers.onSubmitOrder() : "Order ready.";
          }
        }
        functionResponses.push({
          id: fc.id,
          name: fc.name,
          response: { result },
        });
      }
      if (functionResponses.length > 0 && !closed) {
        session.sendToolResponse({ functionResponses });
      }
    }
  };

  try {
    const ai = new GoogleGenAI({ apiKey: tokenData.token, httpOptions: { apiVersion: "v1beta" } });
    session = await ai.live.connect({
      model: tokenData.model,
      config: {},
      callbacks: {
        onopen: () => {
          if (closed) return;
          handlers.onPhase("thinking");
        },
        onmessage: (msg) => {
          void handleMessage(msg);
        },
        onerror: (err) => {
          const reason = err?.message || "Gemini Live connection error.";
          console.error("[Gemini Live]", reason);
          handlers.onError?.(reason);
        },
        onclose: () => {
          if (!closed) finish(true);
        },
      },
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Failed to connect to Gemini Live.";
    console.error("[Gemini Live]", reason);
    handlers.onError?.(reason);
    closed = true;
    cleanup();
    return null;
  }

  processor.onaudioprocess = (e) => {
    if (closed || !session) return;
    const input = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i += 8) sum += input[i] * input[i];
    const rms = Math.sqrt(sum / Math.max(1, Math.ceil(input.length / 8)));
    if (rms > 0.025) lastActivity = Date.now();
    const base64 = encodePcm16Base64(input, micCtx.sampleRate);
    session.sendRealtimeInput({
      audio: { data: base64, mimeType: "audio/pcm;rate=16000" },
    });
  };
  micSource.connect(processor);
  processor.connect(silence);
  silence.connect(micCtx.destination);

  session.sendClientContent({
    turns: [{ role: "user", parts: [{ text: `${opening}\nCurrent order: ${handlers.cart()}` }] }],
    turnComplete: true,
  });

  return {
    close: () => finish(false),
    sendText: (text: string) => {
      if (closed || !session) return;
      lastActivity = Date.now();
      handlers.onPhase("thinking");
      session.sendRealtimeInput({ text });
    },
  };
}
