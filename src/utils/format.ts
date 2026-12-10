/** Display/input formatting helpers. Money is integer kyat everywhere. */

export function formatKyat(n: number): string {
  return n.toLocaleString('en-US');
}

/**
 * Parse a numeric text field into integer kyat. Non-digit characters are
 * ignored; an empty field parses to 0.
 */
export function parseKyat(text: string): number {
  const digits = text.replace(/[^0-9]/g, '');
  if (!digits) {
    return 0;
  }
  return parseInt(digits, 10);
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

/** Local date as YYYY-MM-DD. */
export function todayString(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Local month as YYYY-MM. */
export function currentMonthString(now: Date = new Date()): string {
  return todayString(now).slice(0, 7);
}

/** Local time as HH:MM (24h). */
export function nowTimeString(now: Date = new Date()): string {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}
