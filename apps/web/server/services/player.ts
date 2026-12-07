import { z } from 'zod';
import { prisma } from '@san7/db';
import { addMonths, averageStats, currentMonth, passwordSchema, payTypeSchema, profileSchema } from '@san7/core';
import { hashPassword } from '../auth/password';
import { tempPassword } from '../auth/tokens';
import { type Ctx, requireManager } from '../authz';
import { audit } from '../audit';
import { forbidden, invalid, notFound, zodMessage } from '../errors';
import { captainUserIds, emit } from './notify';
import { announceReview } from './statreview';
import { statsHonor } from './honors';
import { statsOf } from './mappers';

const captainEdit = profileSchema.extend({
  payType: payTypeSchema,
  isCaptain: z.boolean().optional(),
  /** đổi quỹ ↔ đá lẻ: áp dụng ngay từ tháng này hay từ tháng sau (mặc định tháng sau) */
  payFrom: z.enum(['now', 'next']).optional(),
});

type PayState = { payType: string; payTypeFrom: string | null; prevPayType: string | null };

/**
 * Tính trạng thái quỹ/đá lẻ mới khi ĐT đổi (BRD 7.4). Chỉ lưu một mốc đổi: tháng < payTypeFrom dùng prevPayType.
 * - Chọn lại đúng loại đang áp dụng → huỷ lịch đổi tháng sau (nếu có).
 * - "now": đổi từ tháng này (các tháng trước giữ loại cũ); "next": từ tháng sau.
 */
export function nextPayState(before: PayState, payType: string, from: 'now' | 'next', month: string): Partial<PayState> {
  const cur = effectivePayType(before, month);
  const pending = !!before.payTypeFrom && before.payTypeFrom > month;
  if (payType === cur) {
    if (!pending) return {};
    return { payType, payTypeFrom: null, prevPayType: null };
  }
  if (from === 'next') return { payType, payTypeFrom: addMonths(month, 1), prevPayType: cur };
  // đổi ngay: nếu đã có mốc đổi đúng tháng này thì các tháng trước vẫn theo loại trước mốc đó
  const prev = before.payTypeFrom === month && before.prevPayType ? before.prevPayType : cur;
  return prev === payType ? { payType, payTypeFrom: null, prevPayType: null } : { payType, payTypeFrom: month, prevPayType: prev };
}

async function numWarning(teamId: string, num: number | null | undefined, exceptId?: string) {
  if (num == null) return null;
  const n = await prisma.player.count({ where: { teamId, status: 'active', num, id: exceptId ? { not: exceptId } : undefined } });
  return n ? `Số áo ${num} đã có người mặc` : null;
}

/** ĐT thêm cầu thủ trực tiếp (không có tài khoản). */
export async function createPlayer(ctx: Ctx, raw: unknown) {
  requireManager(ctx);
  const p = captainEdit.safeParse(raw);
  if (!p.success) throw invalid(zodMessage(p.error));
  const d = p.data;
  const warning = await numWarning(ctx.teamId, d.num);
  const player = await prisma.player.create({
    data: {
      teamId: ctx.teamId, fullName: d.fullName, nick: d.nick || null, dob: d.dob || null, num: d.num ?? null, foot: d.foot,
      payType: d.payType, styles: d.styles, stats: d.stats, avatarUrl: d.avatarUrl || null, isCaptain: !!d.isCaptain,
    },
  });
  await audit(prisma, ctx, 'player.create', 'player', player.id, null, d);
  return { player, warning };
}

/**
 * ĐT sửa trực tiếp. Đổi quỹ ↔ đá lẻ áp dụng ngay (từ tháng này) hoặc từ tháng sau (BRD 7.4).
 */
export async function updatePlayer(ctx: Ctx, playerId: string, raw: unknown) {
  requireManager(ctx);
  const p = captainEdit.safeParse(raw);
  if (!p.success) throw invalid(zodMessage(p.error));
  const d = p.data;
  const before = await prisma.player.findFirst({ where: { id: playerId, teamId: ctx.teamId } });
  if (!before) throw notFound('Không tìm thấy cầu thủ');
  const payChange = nextPayState(before, d.payType, d.payFrom ?? 'next', currentMonth(ctx.now));
  const warning = await numWarning(ctx.teamId, d.num, playerId);
  const player = await prisma.$transaction(async (tx) => {
    const pl = await tx.player.update({
      where: { id: playerId },
      data: {
        fullName: d.fullName, nick: d.nick || null, dob: d.dob || null, num: d.num ?? null, foot: d.foot, styles: d.styles,
        stats: d.stats, avatarUrl: d.avatarUrl || null, isCaptain: d.isCaptain ?? before.isCaptain, ...payChange,
      },
    });
    await statsHonor(tx, ctx, pl, statsOf(before.stats), d.stats);
    return pl;
  });
  await audit(prisma, ctx, 'player.update', 'player', playerId, before, player);
  return { player, warning };
}

/** ĐT đổi quỹ ↔ đá lẻ ngay ở tab Quỹ: áp dụng từ tháng này hoặc tháng sau; chọn lại loại hiện tại = huỷ hẹn đổi (BRD 7.4). */
export async function setPayType(ctx: Ctx, playerId: string, raw: unknown) {
  requireManager(ctx);
  const p = z.object({ payType: payTypeSchema, from: z.enum(['now', 'next']) }).safeParse(raw);
  if (!p.success) throw invalid(zodMessage(p.error));
  const before = await prisma.player.findFirst({ where: { id: playerId, teamId: ctx.teamId, status: 'active' } });
  if (!before) throw notFound('Không tìm thấy cầu thủ');
  const change = nextPayState(before, p.data.payType, p.data.from, currentMonth(ctx.now));
  const after = await prisma.player.update({ where: { id: playerId }, data: change });
  await audit(prisma, ctx, 'player.pay', 'player', playerId, { payType: before.payType, payTypeFrom: before.payTypeFrom }, change);
  return after;
}

/** Loại quỹ/đá lẻ áp dụng cho một tháng. */
export function effectivePayType(p: { payType: string; payTypeFrom: string | null; prevPayType: string | null }, month: string): string {
  if (p.payTypeFrom && month < p.payTypeFrom && p.prevPayType) return p.prevPayType;
  return p.payType;
}

/** Xoá cầu thủ: đã có dữ liệu trận thì chuyển `left` để giữ thống kê cũ (BRD 4.1). */
export async function removePlayer(ctx: Ctx, playerId: string) {
  requireManager(ctx);
  const p = await prisma.player.findFirst({ where: { id: playerId, teamId: ctx.teamId }, include: { _count: { select: { attendance: true, events: true, dues: true } } } });
  if (!p) throw notFound('Không tìm thấy cầu thủ');
  const hasHistory = p._count.attendance + p._count.events + p._count.dues > 0 || !!p.userId;
  await prisma.$transaction(async (tx) => {
    if (hasHistory) await tx.player.update({ where: { id: playerId }, data: { status: 'left', isCaptain: false } });
    else await tx.player.delete({ where: { id: playerId } });
    const team = await tx.team.findUniqueOrThrow({ where: { id: ctx.teamId }, select: { lineup: true } });
    const lu = Array.isArray(team.lineup) ? (team.lineup as Array<string | null>) : [];
    if (lu.includes(playerId)) await tx.team.update({ where: { id: ctx.teamId }, data: { lineup: lu.map((x) => (x === playerId ? null : x)) } });
    await audit(tx, ctx, hasHistory ? 'player.leave' : 'player.delete', 'player', playerId, p, null);
  });
  return { soft: hasHistory };
}

/**
 * ĐT đặt lại mật khẩu cho thành viên có tài khoản: dùng mật khẩu ĐT nhập (hoặc sinh ngẫu nhiên),
 * đăng xuất mọi phiên của người đó và buộc họ đổi mật khẩu ở lần đăng nhập kế tiếp.
 */
export async function setMemberPassword(ctx: Ctx, playerId: string, password?: string | null) {
  requireManager(ctx);
  const p = await prisma.player.findFirst({ where: { id: playerId, teamId: ctx.teamId, status: 'active' }, include: { user: { select: { id: true, role: true } } } });
  if (!p) throw notFound('Không tìm thấy cầu thủ');
  if (!p.user) throw invalid('Cầu thủ này chưa có tài khoản');
  if (p.user.id === ctx.user.id) throw invalid('Hãy tự đổi mật khẩu của bạn');
  if (p.user.role === 'admin') throw forbidden('Không thể đặt lại mật khẩu quản trị viên');
  if (ctx.role !== 'admin') {
    const cap = await prisma.teamCaptain.findFirst({ where: { userId: p.user.id }, select: { teamId: true } });
    if (cap) throw forbidden('Không thể đặt lại mật khẩu của đội trưởng khác');
  }
  const v = passwordSchema.safeParse(password?.trim() || tempPassword());
  if (!v.success) throw invalid(zodMessage(v.error));
  const pw = v.data;
  const userId = p.user.id;
  const passwordHash = await hashPassword(pw);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: true, lockedUntil: null } });
    await tx.session.deleteMany({ where: { userId } });
    await audit(tx, ctx, 'user.password_reset', 'player', playerId, null, null);
  });
  return { password: pw };
}

/** Thành viên tự sửa hồ sơ → bản chờ duyệt, ghi đè bản chờ cũ (BRD 3.5). */
export async function submitProfileEdit(ctx: Ctx, raw: unknown) {
  if (!ctx.playerId) throw forbidden('Bạn không phải thành viên đội này');
  const p = profileSchema.safeParse(raw);
  if (!p.success) throw invalid(zodMessage(p.error));
  const me = await prisma.player.findUniqueOrThrow({ where: { id: ctx.playerId } });
  await prisma.$transaction(async (tx) => {
    const cur = await tx.profileEdit.findFirst({ where: { playerId: me.id, status: 'pending' } });
    if (cur) await tx.profileEdit.update({ where: { id: cur.id }, data: { payload: p.data } });
    else await tx.profileEdit.create({ data: { teamId: ctx.teamId, playerId: me.id, payload: p.data } });
    if (!cur) {
      await emit(tx, {
        kind: 'edit', teamId: ctx.teamId, recipients: await captainUserIds(tx, ctx.teamId), actorId: ctx.user.id, view: 'duyet',
        text: `${me.nick || me.fullName} gửi cập nhật hồ sơ, chỉ số`,
      });
      await announceReview(tx, ctx, ctx.teamId, me, 'self');
    }
  });
}

export async function approveProfileEdit(ctx: Ctx, editId: string, edited?: unknown) {
  requireManager(ctx);
  const e = await prisma.profileEdit.findFirst({ where: { id: editId, teamId: ctx.teamId, status: 'pending' }, include: { player: true, votes: true } });
  if (!e) throw notFound('Bản cập nhật không còn chờ duyệt');
  // Không sửa gì thêm → chốt theo trung bình bản khai + phiếu đồng đội (cả đội chấm, BRD 4.7)
  const payload = e.payload as Record<string, unknown>;
  const fallback = { ...payload, stats: averageStats([statsOf(payload.stats), ...e.votes.map((v) => statsOf(v.stats))]) };
  const p = profileSchema.safeParse(edited ?? fallback);
  if (!p.success) throw invalid(zodMessage(p.error));
  const d = p.data;
  await prisma.$transaction(async (tx) => {
    const after = await tx.player.update({
      where: { id: e.playerId },
      data: { fullName: d.fullName, nick: d.nick || null, dob: d.dob || null, num: d.num ?? null, foot: d.foot, styles: d.styles, stats: d.stats, avatarUrl: d.avatarUrl || null },
    });
    await statsHonor(tx, ctx, after, statsOf(e.player.stats), d.stats);
    await tx.profileEdit.update({ where: { id: e.id }, data: { status: 'approved', payload: d, decidedById: ctx.user.id, decidedAt: ctx.now } });
    await emit(tx, { kind: 'result', teamId: ctx.teamId, recipients: [e.player.userId], actorId: ctx.user.id, view: 'toi', text: e.votes.length ? `Đội trưởng đã chốt chỉ số của bạn (${e.votes.length} đồng đội chấm)` : 'Đội trưởng đã duyệt cập nhật hồ sơ của bạn' });
    await audit(tx, ctx, 'profile.approve', 'player', e.playerId, e.player, d);
  });
}

export async function rejectProfileEdit(ctx: Ctx, editId: string, reason?: string | null) {
  requireManager(ctx);
  const e = await prisma.profileEdit.findFirst({ where: { id: editId, teamId: ctx.teamId, status: 'pending' }, include: { player: true } });
  if (!e) throw notFound('Bản cập nhật không còn chờ duyệt');
  const why = reason?.trim().slice(0, 200) || null;
  await prisma.$transaction(async (tx) => {
    await tx.profileEdit.update({ where: { id: e.id }, data: { status: 'rejected', reason: why, decidedById: ctx.user.id, decidedAt: ctx.now } });
    await emit(tx, { kind: 'result', teamId: ctx.teamId, recipients: [e.player.userId], actorId: ctx.user.id, text: `Cập nhật hồ sơ bị từ chối${why ? ': ' + why : ''}` });
    await audit(tx, ctx, 'profile.reject', 'player', e.playerId, null, { reason: why });
  });
}
