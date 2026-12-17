const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const parts = (d) => d.split('-').map(Number);
export const dow = (d) => DOW[new Date(`${d}T00:00:00Z`).getUTCDay()];
export const fmtDate = (d) => { if (!d) return '—'; const [y, m, day] = parts(d); return `${day} ${MONTHS[m - 1]} ${y}`; };
export const fmtDateShort = (d) => { if (!d) return '—'; const [, m, day] = parts(d); return `${day} ${MONTHS[m - 1]}`; };
export const fmtDay = (d) => `${dow(d)}, ${fmtDateShort(d)}`;
export const fmtMonth = (ym) => { if (!ym) return '—'; const [y, m] = parts(ym); return `${MONTHS_LONG[m - 1]} ${y}`; };
export const fmtMonthShort = (ym) => { const [y, m] = parts(ym); return `${MONTHS[m - 1]} ${String(y).slice(2)}`; };
export const fmtDateTime = (iso) => {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
};
export const fmtTime = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export const money = (n) => `₹${inr.format(Number(n || 0))}`;
export const pct = (n, digits = 1) => (n === null || n === undefined ? 'N/A' : `${Number(n).toFixed(digits).replace(/\.0+$/, '')}%`);
export const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));

export const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const addMonths = (ym, n) => { const [y, m] = parts(ym); const i = y * 12 + m - 1 + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; };
export const monthOf = (d) => d.slice(0, 7);
export const startOfWeek = (d) => { const day = new Date(`${d}T00:00:00Z`).getUTCDay(); return addDays(d, -((day + 6) % 7)); };
export const daysInMonth = (ym) => { const [y, m] = parts(ym); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

export const classLabel = (grade, board) => `Class ${grade} · ${board === 'State Board' ? 'State' : board}`;
export const comboLabel = (c) => `${classLabel(c.grade, c.board)} · ${c.subject}`;

export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const HUES = [243, 262, 199, 160, 330, 25, 210, 280];
export const avatarColor = (name = '') => {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${HUES[h % HUES.length]} 62% 52%)`;
};

// "R. Selvam" -> "Selvam", "Priya Raman" -> "Priya"
export const firstName = (name = '') => {
  const parts = name.split(/\s+/).filter(Boolean);
  return parts.find((p) => p.replace(/\./g, '').length > 2) || parts[0] || '';
};
