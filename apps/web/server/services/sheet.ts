import { z } from 'zod';
import { prisma } from '@san7/db';
import { isInternal, matchNick, parseBook, SheetFormatError, todayVN, type SheetBook } from '@san7/core';
import { type Ctx, canManage, requireManager } from '../authz';
import { audit } from '../audit';
import { newToken, sha256 } from '../auth/tokens';
import { conflict, invalid, unauthorized } from '../errors';
import { sidesOf } from './internal';
import { sheetScript } from './sheet-script';

/**
 * Google Sheet là sổ gốc thu chi. Apps Script nằm trong sheet gửi số liệu về đây khi sheet đổi;
 * app lưu bản đọc được mới nhất và chỉ hiển thị. Dữ liệu quỹ cũ của app giữ nguyên, ngắt kết nối là dùng lại được.
 */
const linked = { syncedAt: { not: null } };

export const hasSheet = async (teamId: string) => (await prisma.fundSheet.count({ where: { teamId, ...linked } })) > 0;

/** Chặn ghi tiền trên app khi sổ gốc là Google Sheet, tránh hai nơi lệch nhau. */
export async function requireNoSheet(teamId: string) {
  if (await hasSheet(teamId)) throw conflict('Quỹ đang lấy từ Google Sheet. Hãy ghi ở sheet, app sẽ tự cập nhật.');
}

/** Tạo mã mới và trả về đoạn Apps Script để dán vào sheet. Mã cũ hết hiệu lực ngay. */
export async function connectSheet(ctx: Ctx): Promise<{ script: string }> {
  requireManager(ctx);
  const token = newToken();
  const data = { tokenHash: sha256(token), createdById: ctx.user.id };
  await prisma.fundSheet.upsert({ where: { teamId: ctx.teamId }, create: { teamId: ctx.teamId, ...data }, update: data });
  await audit(prisma, ctx, 'sheet.connect', 'fund_sheet', ctx.teamId);
  return { script: sheetScript(process.env.APP_URL ?? 'http://localhost:3000', token) };
}

export async function disconnectSheet(ctx: Ctx) {
  requireManager(ctx);
  await prisma.fundSheet.deleteMany({ where: { teamId: ctx.teamId } });
  await audit(prisma, ctx, 'sheet.disconnect', 'fund_sheet', ctx.teamId);
}

const cell = z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]);
const bodySchema = z.object({ sheets: z.record(z.string().max(60), z.array(z.array(cell).max(120)).max(1500)) });

/** Nhận số liệu từ Apps Script. Sheet đọc không được thì giữ bản cũ và ghi lỗi cho đội trưởng thấy. */
export async function receiveSheet(token: string, raw: unknown, now: Date) {
  const link = token ? await prisma.fundSheet.findUnique({ where: { tokenHash: sha256(token) } }) : null;
  if (!link) throw unauthorized('Mã kết nối không đúng hoặc đã bị thay');
  const p = bodySchema.safeParse(raw);
  if (!p.success) throw invalid('Dữ liệu sheet không đúng dạng');
  let book: SheetBook;
  try {
    book = parseBook(p.data.sheets, todayVN(now));
    if (book.sheetBalance != null && Math.abs(book.sheetBalance - book.balance) > 0.5) {
      throw new SheetFormatError(`Số dư tính lại (${book.balance}) khác ô Số dư ở trang Tổng quan (${book.sheetBalance})`);
    }
  } catch (e) {
    if (!(e instanceof SheetFormatError)) throw e;
    await prisma.fundSheet.update({ where: { teamId: link.teamId }, data: { error: e.message } });
    throw invalid(e.message);
  }
  await prisma.fundSheet.update({ where: { teamId: link.teamId }, data: { data: JSON.parse(JSON.stringify(book)) as object, error: null, syncedAt: now } });
  return { ok: true, balance: book.balance, outstanding: book.outstanding, attendance: await attendanceRows(link.teamId, book, now) };
}

/** Điểm danh các trận gần đây, để Apps Script ghi sang trang "Điểm danh app" (tên theo biệt danh trong sheet). */
async function attendanceRows(teamId: string, book: SheetBook, now: Date) {
  const ms = await prisma.match.findMany({
    where: { teamId, deletedAt: null, date: { lte: todayVN(now) } },
    include: { attendance: { where: { status: 'di' }, include: { player: { select: { nick: true, fullName: true } } } } },
    orderBy: [{ date: 'desc' }, { time: 'desc' }],
    take: 12,
  });
  return ms.map((m) => {
    const name = new Map(m.attendance.map((a) => [a.playerId, matchNick(book.members, [a.player.nick, a.player.fullName]) ?? (a.player.nick || a.player.fullName)]));
    const s = isInternal(m) ? sidesOf(m.sides) : { a: [], b: [] };
    const names = (ids: string[]) => ids.flatMap((id) => name.get(id) ?? []).join(', ');
    const rest = [...name.keys()].filter((id) => !s.a.includes(id) && !s.b.includes(id));
    return [m.date, isInternal(m) ? 'Nội bộ' : 'Đá đối', isInternal(m) ? '' : m.opponent, m.scoreUs ?? '', m.scoreThem ?? '', names(s.a), names(s.b), names(rest)];
  });
}

/** Phần sheet của tab Quỹ. Ghi chú trong sheet có thể riêng tư nên chỉ đội trưởng thấy. */
export async function sheetView(ctx: Ctx) {
  const f = await prisma.fundSheet.findUnique({ where: { teamId: ctx.teamId } });
  if (!f) return null;
  const manage = canManage(ctx.role);
  const book = f.data as unknown as SheetBook | null;
  if (!f.syncedAt || !book) return manage ? { syncedAt: null, error: f.error, book: null, mine: null } : null;
  const me = ctx.playerId ? await prisma.player.findUnique({ where: { id: ctx.playerId }, select: { nick: true, fullName: true } }) : null;
  return {
    syncedAt: f.syncedAt.toISOString(),
    error: manage ? f.error : null,
    mine: me ? matchNick(book.members, [me.nick, me.fullName]) : null,
    book: {
      balance: book.balance, outstanding: book.outstanding, guestOwe: book.guestOwe, ledger: book.ledger,
      debts: book.debts.filter((d) => d.total !== 0), dues: book.dues.slice(-6),
      members: book.members.map((m) => ({ nick: m.nick, type: m.type })),
      matches: [...book.matches].reverse().slice(0, 12).map((m) => ({ date: m.date, kind: m.kind, opponent: m.opponent, cost: m.cost, paid: m.paid, owe: m.owe })),
    },
  };
}
export type SheetView = NonNullable<Awaited<ReturnType<typeof sheetView>>>;
