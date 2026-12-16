import { avatarClear, avatarLive, avatarPush, setAvatarLevel } from "./liveAvatar";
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
  onHighlight: (ids: string[]) => void;
  onIdle: () => void;
};

type Talk = { close: () => void };

function floatToPcm16(samples: Float32Array, inputRate: number): Uint8Array {
  const targetRate = 16000;
  const outLen = Math.max(1, Math.floor((samples.length * targetRate) / inputRate));
  const out = new Int16Array(outLen);
  for (let index = 0; index < outLen; index += 1) {
    const position = (index * inputRate) / targetRate;
    const left = Math.floor(position);
    const right = Math.min(samples.length - 1, left + 1);
    const sample = samples[left] + (samples[right] - samples[left]) * (position - left);
    const clamped = Math.max(-1, Math.min(1, sample));
    out[index] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return new Uint8Array(out.buffer);
}

export async function openLiveTalk(opening: string, lang: Lang, handlers: LiveHandlers): Promise<Talk | null> {
  const tokenResponse = await fetch("/api/realtime", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lang }),
  });
  const token = (await tokenResponse.json()) as { configured?: boolean; value?: string; error?: string };
  if (!token.configured || !token.value) return null;

  await new Promise((resolve) => window.setTimeout(resolve, 180));
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const pc = new RTCPeerConnection();
  const audio = new Audio();
  audio.autoplay = true;
  let closed = false;
  let bargeInMuted = false;
  let activeResponseId: string | null = null;
  const calls = new Set<string>();

  let ready = false;
  let tapCtx: AudioContext | null = null;
  let tapNode: ScriptProcessorNode | null = null;
  const cleanup = () => {
    tapNode?.disconnect();
    tapNode = null;
    void tapCtx?.close();
    tapCtx = null;
    stream.getTracks().forEach((track) => track.stop());
    audio.srcObject = null;
    pc.close();
    setAvatarLevel(0);
    avatarClear();
  };

  const finish = (notify: boolean) => {
    if (closed) return;
    closed = true;
    cleanup();
    if (notify) handlers.onIdle();
  };

  pc.ontrack = (event) => {
    const remoteStream = event.streams[0];
    audio.srcObject = remoteStream;
    audio.muted = avatarLive();
    void audio.play().catch(() => undefined);

    if (!tapCtx && remoteStream) {
      const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        tapCtx = ctx;
        const source = ctx.createMediaStreamSource(remoteStream);
        const processor = ctx.createScriptProcessor(2048, 1, 1);
        const silence = ctx.createGain();
        silence.gain.value = 0;
        processor.onaudioprocess = (e) => {
          if (closed || bargeInMuted) {
            setAvatarLevel(0);
            return;
          }
          const input = e.inputBuffer.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < input.length; i += 4) sum += input[i] * input[i];
          const rms = Math.sqrt(sum / Math.max(1, Math.ceil(input.length / 4)));
          setAvatarLevel(Math.min(1, Math.max(0, (rms - 0.008) / 0.12)));

          const live = avatarLive();
          audio.muted = live;
          if (!live) return;
          avatarPush(floatToPcm16(input, ctx.sampleRate));
        };
        source.connect(processor);
        processor.connect(silence);
        silence.connect(ctx.destination);
        tapNode = processor;
        if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
      }
    }
  };
  for (const track of stream.getTracks()) pc.addTrack(track);
  const channel = pc.createDataChannel("oai-events");

  const send = (event: unknown) => {
    if (channel.readyState === "open") channel.send(JSON.stringify(event));
  };

  const answerTool = async (callId: string, name: string, raw: string) => {
    if (calls.has(callId)) return;
    calls.add(callId);
    let output = "ok";
    try {
      const args = JSON.parse(raw || "{}") as {
        op?: string;
        itemId?: string;
        quantity?: number;
        sizeId?: string;
        extraIds?: string[];
        note?: string;
        itemIds?: string[];
        confirmed?: boolean;
      };
      if (name === "get_cart") output = handlers.cart();
      if (name === "show_items") handlers.onHighlight((args.itemIds ?? []).filter((id) => typeof id === "string"));
      if (name === "update_order" && (args.op === "add" || args.op === "set_qty" || args.op === "remove" || args.op === "clear")) {
        output = handlers.onAction({
          op: args.op,
          itemId: args.itemId,
          quantity: args.quantity,
          sizeId: args.sizeId,
          extraIds: args.extraIds,
          note: args.note,
        });
        if (args.itemId) handlers.onHighlight([args.itemId]);
      }
      if (name === "submit_order") {
        if (!args.confirmed) {
          output = "Ask the guest for explicit confirmation before submitting.";
        } else {
          output = handlers.onSubmitOrder ? await handlers.onSubmitOrder() : "Order ready to confirm on screen.";
        }
      }
    } catch {
      output = "The tool arguments were not valid.";
    }
    send({
      type: "conversation.item.create",
      item: { type: "function_call_output", call_id: callId, output },
    });
    send({ type: "response.create" });
  };

  channel.addEventListener("open", () => {
    send({
      type: "conversation.item.create",
      item: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: `${opening}\nCurrent order: ${handlers.cart()}` }],
      },
    });
    send({ type: "response.create" });
    handlers.onPhase("thinking");
  });

  channel.addEventListener("message", (event) => {
    const message = JSON.parse(event.data as string) as {
      type?: string;
      delta?: string;
      transcript?: string;
      name?: string;
      arguments?: string;
      call_id?: string;
      response?: { id?: string };
    };
    if (message.type === "input_audio_buffer.speech_started") {
      bargeInMuted = true;
      setAvatarLevel(0);
      avatarClear();
      audio.muted = true;
      if (activeResponseId) {
        send({ type: "response.cancel" });
        activeResponseId = null;
      }
      handlers.onPhase("listening");
    }
    if (message.type === "response.created") {
      bargeInMuted = false;
      activeResponseId = message.response?.id ?? "active";
      audio.muted = avatarLive();
      handlers.onPhase("speaking");
    }
    if (message.type === "conversation.item.input_audio_transcription.completed" && message.transcript) {
      handlers.onHeard(message.transcript);
    }
    if (message.type === "response.output_audio_transcript.done" && message.transcript) {
      handlers.onSaid(message.transcript);
    }
    if (message.type === "response.function_call_arguments.done" && message.call_id && message.name) {
      handlers.onPhase("thinking");
      void answerTool(message.call_id, message.name, message.arguments ?? "");
    }
    if (message.type === "response.done") {
      activeResponseId = null;
      if (!bargeInMuted) handlers.onPhase("listening");
    }
  });

  pc.onconnectionstatechange = () => {
    if (ready && pc.connectionState === "failed") finish(true);
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  const sdpResponse = await fetch("https://api.openai.com/v1/realtime/calls", {
    method: "POST",
    body: offer.sdp,
    headers: {
      Authorization: `Bearer ${token.value}`,
      "Content-Type": "application/sdp",
    },
  });
  if (!sdpResponse.ok) {
    closed = true;
    cleanup();
    return null;
  }
  await pc.setRemoteDescription({ type: "answer", sdp: await sdpResponse.text() });
  ready = true;
  return { close: () => finish(false) };
}
