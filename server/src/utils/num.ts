/** Rounds half away from zero, correcting binary drift such as 1.005. */
export function round(n: number, dp: number) {
  const f = 10 ** dp;
  const x = Math.abs(n) * f;
  return (Math.sign(n) * Math.round(x + x * 1e-12 + 1e-9)) / f || 0;
}
export const r2 = (n: number) => round(n, 2);
export const r3 = (n: number) => round(n, 3);
export const r4 = (n: number) => round(n, 4);
export const sum = <T>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + (f(x) || 0), 0);

/** 1234567.5 -> 12,34,567.50 (South Asian grouping) */
export function money(n: number) {
  const [i, d] = Math.abs(r2(n)).toFixed(2).split('.');
  const last = i.slice(-3);
  const rest = i.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${n < 0 ? '-' : ''}${rest ? `${rest},` : ''}${last}.${d}`;
}

const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function words(n: number): string {
  if (n < 20) return ones[n];
  if (n < 100) return `${tens[Math.floor(n / 10)]} ${ones[n % 10]}`.trim();
  if (n < 1000) return `${ones[Math.floor(n / 100)]} Hundred ${words(n % 100)}`.trim();
  if (n < 1e5) return `${words(Math.floor(n / 1000))} Thousand ${words(n % 1000)}`.trim();
  if (n < 1e7) return `${words(Math.floor(n / 1e5))} Lakh ${words(n % 1e5)}`.trim();
  return `${words(Math.floor(n / 1e7))} Crore ${words(n % 1e7)}`.trim();
}
export function amountInWords(n: number) {
  const v = Math.round(Math.abs(n) * 100);
  const rs = Math.floor(v / 100);
  const p = v % 100;
  return `Rupees ${rs ? words(rs) : 'Zero'}${p ? ` and ${words(p)} Paisa` : ''} Only`;
}
