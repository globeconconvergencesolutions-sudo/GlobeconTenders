/** "14:32 EAT" (or "14:32 EAT, 27 Nov" when not today) — how the region reads times. */
export function formatPortalTime(date: Date, now = new Date()): string {
  const options = { timeZone: "Africa/Nairobi" } as const;
  const time = date.toLocaleTimeString("en-GB", { ...options, hour: "2-digit", minute: "2-digit" });
  const day = date.toLocaleDateString("en-GB", { ...options, day: "numeric", month: "short" });
  const today = now.toLocaleDateString("en-GB", { ...options, day: "numeric", month: "short" });
  return day === today ? `${time} EAT` : `${time} EAT, ${day}`;
}
