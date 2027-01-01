export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export function today(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(now);
}
export function display(day: string, options: Intl.DateTimeFormatOptions) {
  return new Date(day).toLocaleDateString("en-GB", {
    ...options,
    timeZone: "UTC",
  });
}
export function move(day: string, count: number, month = false) {
  const d = new Date(day);
  if (month) d.setUTCMonth(d.getUTCMonth() + count, 1);
  else d.setUTCDate(d.getUTCDate() + count);
  return d.getUTCFullYear() > 0 && d.getUTCFullYear() < 10000
    ? d.toISOString().slice(0, 10)
    : day;
}
export function days(day: string, month: boolean) {
  const first = month ? day.slice(0, 8) + "01" : day;
  const mondayOffset = (new Date(first).getUTCDay() + 6) % 7;
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return Array.from(
    { length: month ? mondayOffset + last.getUTCDate() : 7 },
    (_, i) => (month && i < mondayOffset ? "" : move(first, i - mondayOffset)),
  );
}
