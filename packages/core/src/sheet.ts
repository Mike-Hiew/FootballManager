import { normName } from './text';

/**
 * Sổ thu chi trên Google Sheet (sổ gốc của đội). File này đọc các trang tính thành số liệu quỹ.
 * Số tiền trong sheet và trong mọi kết quả ở đây tính bằng NGHÌN đồng.
 * Đọc theo tên cột nên chèn thêm cột hay đổi thứ tự cột không làm sai.
 */
export type Cell = string | number | boolean | null | undefined;
export type SheetRows = readonly (readonly Cell[])[];
export type SheetInput = Readonly<Record<string, SheetRows>>;

/** T = đá lẻ thắng, B = đá lẻ thua, Q = quỹ thua, X = theo Giá mỗi người; số = đã đóng. */
export type Mark = number | 'T' | 'B' | 'Q' | 'X';

export interface SheetMember { nick: string; name: string; aliases: string[]; type: 'quy' | 'le'; active: boolean; from: string | null; advance: number; row: number }
export interface SheetMatch {
  date: string; kind: string; opponent: string; pitch: number; water: number; other: number; contrib: number; cost: number;
  guests: number; guestPaid: number; price: number; marks: Record<string, Mark>; paid: number; owe: number; note: string; row: number;
}
export interface SheetDues { month: string; level: number; paid: Record<string, number> }
export interface SheetEntry { date: string; dir: 'thu' | 'chi'; cat: string; text: string; amount: number; note: string; row: number }
export interface SheetPrices { away: number; win: number; lose: number; duesLose: number; opening: number }
export interface SheetLedgerRow { date: string; amount: number; cat: string; text: string }
export interface SheetDebt { nick: string; dues: { month: string; amount: number }[]; games: { date: string; row: number; amount: number }[]; advance: number; total: number }
export interface SheetBook {
  members: SheetMember[]; matches: SheetMatch[]; dues: SheetDues[]; entries: SheetEntry[]; prices: SheetPrices;
  ledger: SheetLedgerRow[]; balance: number; debts: SheetDebt[]; guestOwe: number; outstanding: number;
  /** số dư ô tổng của chính sheet; khác `balance` nghĩa là công thức sheet hoặc cách đọc đang sai */
  sheetBalance: number | null;
}

export class SheetFormatError extends Error {}

const text = (c: Cell) => String(c ?? '').trim();

/** Nhận cả số thô (1060) lẫn số đã định dạng kiểu Việt ("1.060", "-", "−616"). */
export function sheetNum(c: Cell): number {
  if (typeof c === 'number') return Number.isFinite(c) ? c : 0;
  const s = text(c).replace(/\s/g, '').replace(/−/g, '-').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!s || s === '-') return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

const isNumeric = (c: Cell) => typeof c === 'number' || /^[-−]?\d{1,3}(\.\d{3})+$|^[-−]?\d+([.,]\d+)?$/.test(text(c));
const p2 = (n: number) => String(n).padStart(2, '0');

/** "25/03/2026", "03/2026", "2026-03-25…" hoặc số ngày của Sheets → "YYYY-MM-DD"; không đọc được thì null. */
export function sheetDate(c: Cell): string | null {
  if (typeof c === 'number' && c > 20000 && c < 90000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(c) * 864e5).toISOString().slice(0, 10);
  const s = text(c);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${p2(+m[2])}-${p2(+m[1])}`;
  m = /^(\d{1,2})\/(\d{4})$/.exec(s);
  return m ? `${m[2]}-${p2(+m[1])}-01` : null;
}

function table(input: SheetInput, name: string, first: string, required: readonly string[]) {
  const rows = input[name];
  if (!rows) throw new SheetFormatError(`Không thấy trang "${name}" trong Google Sheet`);
  const h = rows.findIndex((r) => r.some((c) => text(c) === first) && required.every((k) => r.some((c) => text(c) === k)));
  if (h < 0) throw new SheetFormatError(`Trang "${name}" thiếu cột: ${[first, ...required].join(', ')}`);
  const head = rows[h].map(text);
  const at = (k: string) => head.indexOf(k);
  return { head, at, start: h + 1, rows, get: (r: readonly Cell[], k: string): Cell => (at(k) < 0 ? '' : r[at(k)]) };
}

function readPrices(input: SheetInput): SheetPrices {
  const rows = input['Cài đặt'] ?? [];
  const v = (starts: string, def: number) => {
    const r = rows.find((x) => text(x[0]).startsWith(starts));
    return r && text(r[1]) !== '' ? sheetNum(r[1]) : def;
  };
  return {
    away: v('Giá đá lẻ mặc định', 60), opening: v('Số dư đầu kỳ', 0),
    win: v('Nội bộ: đá lẻ thắng', 60), lose: v('Nội bộ: đá lẻ thua', 75), duesLose: v('Nội bộ: quỹ thua', 15),
  };
}

function readMark(c: Cell): Mark | null {
  const s = text(c);
  if (!s) return null;
  if (isNumeric(c)) return sheetNum(c);
  const u = s.toUpperCase();
  return u === 'T' || u === 'B' || u === 'Q' || u === 'X' ? u : null;
}

export const markPrice = (k: Mark, price: number, p: SheetPrices) =>
  typeof k === 'number' ? 0 : k === 'T' ? p.win : k === 'B' ? p.lose : k === 'Q' ? p.duesLose : price;

export function parseBook(input: SheetInput, today: string): SheetBook {
  const prices = readPrices(input);

  const tm = table(input, 'Thành viên', 'Biệt danh', ['Họ tên', 'Loại']);
  const members: SheetMember[] = [];
  for (let i = tm.start; i < tm.rows.length; i++) {
    const r = tm.rows[i];
    if (text(r[0]).startsWith('Người cũ')) break;
    const nick = text(tm.get(r, 'Biệt danh'));
    if (!nick) continue;
    members.push({
      nick, name: text(tm.get(r, 'Họ tên')), aliases: [text(tm.get(r, 'Zalo')), ...text(tm.get(r, 'Tên ở sheet cũ')).split(',')].map((x) => x.trim()).filter((x) => x && x !== '(mới)'),
      type: text(tm.get(r, 'Loại')) === 'Quỹ' ? 'quy' : 'le', active: text(tm.get(r, 'Trạng thái')) !== 'Nghỉ', from: null, advance: sheetNum(tm.get(r, 'Đã đưa trước')), row: i + 1,
    });
  }
  const byNick = new Map(members.map((m) => [m.nick, m]));

  const dues: SheetDues[] = [];
  for (const name of Object.keys(input).filter((k) => /^Quỹ \d{4}$/.test(k)).sort()) {
    const year = name.slice(-4);
    const t = table(input, name, 'Biệt danh', ['Loại', 'Đóng quỹ từ']);
    const c0 = t.at('Đóng quỹ từ') + 1;
    const months = Array.from({ length: 12 }, (_, i): SheetDues => ({ month: `${year}-${p2(i + 1)}`, level: 0, paid: {} }));
    for (let i = t.start; i < t.rows.length; i++) {
      const r = t.rows[i];
      const a = text(t.get(r, 'Biệt danh'));
      if (a.startsWith('Mức đóng')) months.forEach((d, k) => { d.level = sheetNum(r[c0 + k]); });
      const m = byNick.get(a);
      if (!m) continue;
      m.from ??= sheetDate(t.get(r, 'Đóng quỹ từ'))?.slice(0, 7) ?? null;
      months.forEach((d, k) => { if (text(r[c0 + k]) !== '') d.paid[a] = sheetNum(r[c0 + k]); });
    }
    dues.push(...months);
  }

  const tt = table(input, 'Trận đấu', 'Ngày', ['Loại trận', 'Tiền sân']);
  const matches: SheetMatch[] = [];
  for (let i = tt.start; i < tt.rows.length; i++) {
    const r = tt.rows[i];
    const date = sheetDate(tt.get(r, 'Ngày'));
    if (!date) continue;
    const n = (k: string) => sheetNum(tt.get(r, k));
    const kind = text(tt.get(r, 'Loại trận'));
    const marks: Record<string, Mark> = {};
    for (const m of members) {
      const k = readMark(tt.get(r, m.nick));
      if (k != null) marks[m.nick] = k;
    }
    const cost = n('Tiền sân') + n('Nước') + n('Chi khác') - n('Đối thủ góp');
    const guests = n('Khách vãng lai (người)');
    const guestPaid = n('Khách đã trả');
    const ks = Object.values(marks);
    const heads = ks.filter((k) => typeof k === 'number' || k === 'X').length + guests;
    const fixed = text(tt.get(r, 'Giá chốt (nếu có)'));
    const price = fixed ? sheetNum(tt.get(r, 'Giá chốt (nếu có)')) : kind === 'Nội bộ' ? 0 : kind === 'Chia đều' ? (heads ? Math.ceil(cost / heads) : 0) : prices.away;
    const paid = ks.reduce<number>((s, k) => s + (typeof k === 'number' ? k : 0), 0) + guestPaid;
    const guestOwe = guests > 0 ? Math.max(0, guests * (kind === 'Nội bộ' ? prices.win : price) - guestPaid) : 0;
    const owe = ks.reduce<number>((s, k) => s + markPrice(k, price, prices), 0) + guestOwe;
    matches.push({ date, kind, opponent: text(tt.get(r, 'Đối thủ')), pitch: n('Tiền sân'), water: n('Nước'), other: n('Chi khác'), contrib: n('Đối thủ góp'), cost, guests, guestPaid, price, marks, paid, owe, note: text(tt.get(r, 'Ghi chú')), row: i + 1 });
  }

  const te = table(input, 'Thu chi khác', 'Ngày', ['Thu / Chi', 'Số tiền']);
  const entries: SheetEntry[] = [];
  for (let i = te.start; i < te.rows.length; i++) {
    const r = te.rows[i];
    const date = sheetDate(te.get(r, 'Ngày'));
    const dir = text(te.get(r, 'Thu / Chi')).toLowerCase();
    if ((dir !== 'thu' && dir !== 'chi') || !sheetNum(te.get(r, 'Số tiền'))) continue;
    entries.push({ date: date ?? today, dir, cat: text(te.get(r, 'Hạng mục')) || 'Khác', text: text(te.get(r, 'Nội dung')), amount: sheetNum(te.get(r, 'Số tiền')), note: text(te.get(r, 'Ghi chú')), row: i + 1 });
  }

  const ledger: SheetLedgerRow[] = [];
  for (const d of dues) {
    const v = Object.values(d.paid).filter((x) => x > 0);
    if (v.length) ledger.push({ date: `${d.month}-01`, amount: v.reduce((a, b) => a + b, 0), cat: 'Quỹ tháng', text: `Quỹ T${+d.month.slice(5)}/${d.month.slice(0, 4)}, ${v.length} người` });
  }
  for (const m of matches) {
    const label = m.kind === 'Nội bộ' ? 'Đá nội bộ' : m.opponent ? `Gặp ${m.opponent}` : 'Trận đấu';
    if (m.cost) ledger.push({ date: m.date, amount: -m.cost, cat: 'Tiền sân, nước', text: label + (m.contrib ? ` (đối thủ góp ${m.contrib}k)` : '') });
    if (m.paid) ledger.push({ date: m.date, amount: m.paid, cat: 'Thu theo trận', text: label });
  }
  for (const e of entries) ledger.push({ date: e.date, amount: e.dir === 'thu' ? e.amount : -e.amount, cat: e.cat, text: e.text });
  ledger.sort((a, b) => b.date.localeCompare(a.date) || a.amount - b.amount);
  const balance = prices.opening + ledger.reduce((s, x) => s + x.amount, 0);

  const month = today.slice(0, 7);
  const debts = members.map((m): SheetDebt => {
    const ds = m.type === 'quy' && m.from
      ? dues.filter((d) => d.level > 0 && d.month >= m.from! && d.month <= month && d.paid[m.nick] === undefined).map((d) => ({ month: d.month, amount: d.level })) : [];
    const games = matches.flatMap((g) => {
      const k = g.marks[m.nick];
      const amount = k === undefined ? 0 : markPrice(k, g.price, prices);
      return amount ? [{ date: g.date, row: g.row, amount }] : [];
    });
    return { nick: m.nick, dues: ds, games, advance: m.advance, total: [...ds, ...games].reduce((s, x) => s + x.amount, 0) - m.advance };
  });
  const guestOwe = matches.reduce((s, m) => s + m.owe, 0) - debts.reduce((s, d) => s + d.games.reduce((a, g) => a + g.amount, 0), 0);

  const ov = input['Tổng quan'];
  const oi = ov?.findIndex((r) => text(r[0]) === 'Số dư quỹ hiện tại') ?? -1;
  return {
    members, matches, dues: dues.filter((d) => d.level || Object.keys(d.paid).length), entries, prices, ledger, balance, debts, guestOwe,
    outstanding: debts.reduce((s, d) => s + d.total, 0) + guestOwe,
    sheetBalance: ov && oi >= 0 && text(ov[oi + 1]?.[0]) !== '' ? sheetNum(ov[oi + 1][0]) : null,
  };
}

/** Ghép một người trên app (hoặc tên ở ảnh chuyển khoản) với biệt danh trong sheet; chỉ nhận khi đúng một người khớp. */
export function matchNick(members: readonly Pick<SheetMember, 'nick' | 'name' | 'aliases'>[], names: readonly (string | null | undefined)[]): string | null {
  for (const raw of names) {
    const n = normName(raw);
    if (!n) continue;
    for (const pick of [(m: (typeof members)[number]) => [m.nick], (m: (typeof members)[number]) => [m.name, ...m.aliases]]) {
      const hit = members.filter((m) => pick(m).some((x) => normName(x) === n));
      if (hit.length === 1) return hit[0].nick;
    }
  }
  return null;
}
