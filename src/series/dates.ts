// The publishing dates of a series: one a day, starting after every date already taken.

const nextDay = (date: string): string => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

/** `count` dates in a row; the first is the day after the latest taken date, never before tomorrow. */
export function planDates(taken: string[], today: string, count: number): string[] {
  const last = taken.reduce((m, d) => (d > m ? d : m), today);
  const out: string[] = [];
  let day = last;
  for (let i = 0; i < count; i++) {
    day = nextDay(day);
    out.push(day);
  }
  return out;
}
