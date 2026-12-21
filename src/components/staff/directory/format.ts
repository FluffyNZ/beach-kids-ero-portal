const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const parts = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return { y, m: m - 1, d };
};
/** "18 Jan" */
export const shortDate = (iso: string) => {
  const p = parts(iso);
  return `${p.d} ${MONTHS[p.m].slice(0, 3)}`;
};
/** "12 February 2027" */
export const longDate = (iso: string) => {
  const p = parts(iso);
  return `${p.d} ${MONTHS[p.m]} ${p.y}`;
};
export const daysWords = (n: number) => `${Math.abs(n)} ${Math.abs(n) === 1 ? "day" : "days"}`;

/** Accent-insensitive search text. */
export function normalise(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
