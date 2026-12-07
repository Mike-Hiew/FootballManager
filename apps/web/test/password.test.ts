import { describe, expect, it } from 'vitest';
import { prisma } from '@san7/db';
import * as player from '@/server/services/player';
import * as auth from '@/server/services/auth';
import { verifyPassword } from '@/server/auth/password';
import { ADMIN, CAPTAIN, DOM, MEMBER, ctxFor, expectStatus } from './helpers';

const extra = { foot: 'Phải', payType: 'le', stats: {} };
const session = (id: string, userId: string) => prisma.session.create({ data: { id, userId, expiresAt: new Date(Date.now() + 864e5) } });

describe('ĐT đặt lại mật khẩu thành viên', () => {
  it('đặt mật khẩu → đăng xuất mọi phiên + buộc đổi; thành viên đổi xong thì hết buộc', async () => {
    await session('s-old', 'u-p9');
    const cap = await ctxFor(CAPTAIN, DOM);
    const { password } = await player.setMemberPassword(cap, 'p9', 'bongda2026');
    expect(password).toBe('bongda2026');
    let u = await prisma.user.findUniqueOrThrow({ where: { id: 'u-p9' } });
    expect(u.mustChangePassword).toBe(true);
    expect(await verifyPassword(u.passwordHash, 'bongda2026')).toBe(true);
    expect(await prisma.session.count({ where: { userId: 'u-p9' } })).toBe(0);

    // đăng nhập lại (2 thiết bị), đổi trên một máy
    await session('s-a', 'u-p9');
    await session('s-b', 'u-p9');
    const me = { ...(await ctxFor(MEMBER, DOM)).user, mustChangePassword: true };
    await expectStatus(auth.changePassword(me, 's-a', { password: 'sanbong789', confirm: 'sanbong78' }), 422);
    await expectStatus(auth.changePassword(me, 's-a', { password: 'bongda2026', confirm: 'bongda2026' }), 422);
    await auth.changePassword(me, 's-a', { password: 'sanbong789', confirm: 'sanbong789' });
    u = await prisma.user.findUniqueOrThrow({ where: { id: 'u-p9' } });
    expect(u.mustChangePassword).toBe(false);
    expect(await verifyPassword(u.passwordHash, 'sanbong789')).toBe(true);
    expect((await prisma.session.findMany({ where: { userId: 'u-p9' } })).map((s) => s.id)).toEqual(['s-a']);

    // tự đổi ở "Của tôi": không cần mật khẩu cũ, nhưng phải khác mật khẩu hiện tại
    await expectStatus(auth.changePassword(me, 's-a', { password: 'sanbong789', confirm: 'sanbong789' }), 422);
    await auth.changePassword(me, 's-a', { password: 'khac12345', confirm: 'khac12345' });
    u = await prisma.user.findUniqueOrThrow({ where: { id: 'u-p9' } });
    expect(await verifyPassword(u.passwordHash, 'khac12345')).toBe(true);
  });

  it('để trống → sinh mật khẩu tạm 8 ký tự; mật khẩu yếu bị từ chối', async () => {
    const cap = await ctxFor(CAPTAIN, DOM);
    const { password } = await player.setMemberPassword(cap, 'p8', null);
    expect(password).toMatch(/^[a-z2-9]{8}$/);
    await expectStatus(player.setMemberPassword(cap, 'p8', '123'), 422);
  });

  it('phân quyền: thành viên không được đặt; ĐT không đặt cho mình/admin/ĐT đội khác/cầu thủ chưa có TK', async () => {
    const mem = await ctxFor(MEMBER, DOM);
    await expectStatus(player.setMemberPassword(mem, 'p3', 'bongda2026'), 403);
    const cap = await ctxFor(CAPTAIN, DOM);
    await expectStatus(player.setMemberPassword(cap, 'p2', 'bongda2026'), 422);
    const adm = await prisma.user.findUniqueOrThrow({ where: { phone: ADMIN } });
    await prisma.player.create({ data: { id: 'p-adm', teamId: DOM, fullName: 'Quản Trị', ...extra, userId: adm.id } });
    await expectStatus(player.setMemberPassword(cap, 'p-adm', 'bongda2026'), 403);
    await prisma.player.create({ data: { id: 'p-q2', teamId: DOM, fullName: 'ĐT Phố Huế', ...extra, userId: 'u-q2' } });
    await expectStatus(player.setMemberPassword(cap, 'p-q2', 'bongda2026'), 403);
    await prisma.player.create({ data: { id: 'p-none', teamId: DOM, fullName: 'Chưa Có TK', ...extra } });
    await expectStatus(player.setMemberPassword(cap, 'p-none', 'bongda2026'), 422);
    // admin thì đặt được cho ĐT đội khác
    const admin = await ctxFor(ADMIN, DOM);
    expect((await player.setMemberPassword(admin, 'p-q2', 'bongda2026')).password).toBe('bongda2026');
  });
});
