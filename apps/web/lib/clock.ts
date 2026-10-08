/**
 * The server's clock, so a fast or slow device doesn't show picks as locked
 * when the server still takes them (or the reverse). Each round response
 * carries the server time; the device's offset from it is kept here.
 */
let offset = 0;

export function syncServerTime(serverTime: string | undefined): void {
  const parsed = serverTime ? Date.parse(serverTime) : Number.NaN;
  if (Number.isFinite(parsed)) offset = parsed - Date.now();
}

export function serverNow(): number {
  return Date.now() + offset;
}
