type Controls = {
  speak: (pcm: Uint8Array) => Promise<void>;
  push: (pcm: Uint8Array) => void;
  clear: () => void;
};

let ticket = 0;
let controls: Controls | null = null;
let status: "pending" | "live" | "off" = "pending";
let pending: Array<(ready: boolean) => void> = [];

function settle(ready: boolean) {
  const waiters = pending;
  pending = [];
  for (const resolve of waiters) resolve(ready);
}

export function openAvatarAttempt() {
  ticket += 1;
  controls = null;
  status = "pending";
  return ticket;
}

export function bindAvatar(attempt: number, next: Controls | null) {
  if (attempt !== ticket) return;
  controls = next;
  status = next ? "live" : "off";
  settle(Boolean(next));
}

export function waitForAvatar(timeoutMs = 7000) {
  if (status === "live") return Promise.resolve(true);
  if (status === "off") return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const finish = (ready: boolean) => {
      window.clearTimeout(timer);
      pending = pending.filter((waiter) => waiter !== finish);
      resolve(ready);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    pending.push(finish);
  });
}

export function avatarPush(pcm: Uint8Array) {
  controls?.push(pcm);
}

export function avatarSpeak(pcm: Uint8Array) {
  return controls?.speak(pcm) ?? Promise.resolve();
}

export function avatarClear() {
  controls?.clear();
}

const levelListeners = new Set<(level: number) => void>();

export function setAvatarLevel(level: number) {
  for (const listener of levelListeners) listener(level);
}

export function subscribeAvatarLevel(listener: (level: number) => void) {
  levelListeners.add(listener);
  return () => {
    levelListeners.delete(listener);
  };
}

export function avatarLive() {
  return status === "live";
}
