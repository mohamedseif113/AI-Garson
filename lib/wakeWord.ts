const WAKE =
  /(?:^|[\s,])(?:(?:hey|hello|hi|merhaba|selam)\s+)?(?:garson(?:um)?|garson\s+han[ıi]m|waiter)\b/i;

export function commandAfterWake(raw: string) {
  const match = WAKE.exec(raw);
  if (!match) return null;
  return raw.slice(match.index + match[0].length).replace(/^[\s,.:;!?\-]+/, "").trim();
}
