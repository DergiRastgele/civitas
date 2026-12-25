/**
 * dergirastgele (`?embed`): the neighbourhood keeps Turkey's time. The game's sun rises at 6 and sets at 18 all year, so the
 * real hour is stretched to it: at sunset in Istanbul, in any month, the scene's sun sets too.
 */
export function istanbulLightHour(now = Date.now()): number {
  const t = new Date(now + 3 * 3600_000); // Turkey is UTC+3 all year
  const h = t.getUTCHours() + t.getUTCMinutes() / 60 + t.getUTCSeconds() / 3600;
  const season = Math.cos(((t.getTime() / 86400_000 - 354.5) / 365.2425) * 2 * Math.PI); // 1 at the winter solstice (21 December), -1 at the summer one
  const rise = 7 + 1.45 * season, set = 19.1 - 1.5 * season; // Istanbul, within about a quarter of an hour
  if (h >= rise && h < set) return 6 + ((h - rise) / (set - rise)) * 12;
  return (18 + (((h - set + 24) % 24) / (24 - (set - rise))) * 12) % 24;
}
