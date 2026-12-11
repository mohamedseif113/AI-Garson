export async function audioBlobToPcm16(blob: Blob): Promise<Uint8Array> {
  const audioCtx = new AudioContext();
  try {
    const decoded = await audioCtx.decodeAudioData(await blob.arrayBuffer());
    const channel = decoded.getChannelData(0);
    const targetRate = 16000;
    const length = Math.max(1, Math.floor((channel.length * targetRate) / decoded.sampleRate));
    const pcm = new Int16Array(length);
    for (let index = 0; index < length; index += 1) {
      const position = (index * decoded.sampleRate) / targetRate;
      const left = Math.floor(position);
      const right = Math.min(channel.length - 1, left + 1);
      const sample = channel[left] + (channel[right] - channel[left]) * (position - left);
      const clamped = Math.max(-1, Math.min(1, sample));
      pcm[index] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return new Uint8Array(pcm.buffer);
  } finally {
    await audioCtx.close();
  }
}
