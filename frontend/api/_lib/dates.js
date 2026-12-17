// Date helpers. All "today" logic uses the centre's local date (Asia/Kolkata).
// Dates are passed around as 'YYYY-MM-DD' strings; months as 'YYYY-MM'.
export const TZ = 'Asia/Kolkata';

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export function todayIST(now = new Date()) {
  if (process.env.RTC_FAKE_TODAY && process.env.NODE_ENV !== 'production') return process.env.RTC_FAKE_TODAY;
  return fmt.format(now); // en-CA formats as YYYY-MM-DD
}

export const monthOf = (date) => date.slice(0, 7);
export const monthStart = (ym) => `${ym}-01`;
export const currentMonthIST = () => monthOf(todayIST());

export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

// Inclusive list of months from start to end ('YYYY-MM'), across years.
export function monthRange(startYm, endYm) {
  if (endYm < startYm) return [];
  const out = [];
  for (let m = startYm; m <= endYm; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(last).padStart(2, '0')}`;
}

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const isValidDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const isValidMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
