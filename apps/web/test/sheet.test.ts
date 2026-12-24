import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '@san7/db';
import * as fund from '@/server/services/fund';
import * as payment from '@/server/services/payment';
import * as sheet from '@/server/services/sheet';
import { CAPTAIN, DOM, MEMBER, ctxFor, expectStatus } from './helpers';

const NOW = new Date('2026-12-24T05:00:00Z');
const H = ['Ngày', 'Loại trận', 'Đối thủ', 'Tiền sân', 'Quang Còi', 'Người Mới', 'Ghi chú'];
const payload = (balance: number) => ({
  sheets: {
    'Tổng quan': [['Số dư quỹ hiện tại'], [balance]],
    'Thành viên': [['Biệt danh', 'Họ tên', 'Loại', 'Đã đưa trước'], ['Quang Còi', 'x', 'Quỹ', ''], ['Người Mới', 'y', 'Đá lẻ', '']],
    'Quỹ 2026': [['Biệt danh', 'Loại', 'Đóng quỹ từ', ...Array(12).fill('')], ['Mức đóng / tháng', '', '', ...Array(10).fill(''), 300, ''], ['Quang Còi', 'Quỹ', '2026-11-01', ...Array(12).fill('')]],
    'Trận đấu': [H, ['2026-12-23', 'Nội bộ', '', 1000, 'Q', 60, 'ghi chú riêng']],
    'Thu chi khác': [['Ngày', 'Thu / Chi', 'Hạng mục', 'Nội dung', 'Số tiền']],
    'Cài đặt': [['Nội bộ: quỹ thua', 15]],
  },
});
const tokenOf = (script: string) => /const MA = "([^"]+)"/.exec(script)![1];

describe('Google Sheet là sổ gốc', () => {
  afterAll(async () => { await prisma.fundSheet.deleteMany({ where: { teamId: DOM } }); });

  it('chỉ đội trưởng nối được; mã sai hoặc mã cũ bị từ chối', async () => {
    await expectStatus(sheet.connectSheet(await ctxFor(MEMBER, DOM)), 403);
    const cap = await ctxFor(CAPTAIN, DOM);
    const old = tokenOf((await sheet.connectSheet(cap)).script);
    await sheet.connectSheet(cap);
    await expectStatus(sheet.receiveSheet(old, payload(-940), NOW), 401);
    await expectStatus(sheet.receiveSheet('', payload(-940), NOW), 401);
  });

  it('mới tạo mã, chưa có số liệu thì app vẫn ghi quỹ như cũ', async () => {
    const cap = await ctxFor(CAPTAIN, DOM);
    const e = await fund.addManualEntry(cap, { kind: 'in', amount: 1000, date: '2026-10-01', note: 'thử' });
    await fund.deleteManualEntry(cap, e.id);
  });

  it('nhận số liệu: hiện đúng số dư và nợ, khoá ghi tiền trên app, giữ kín ghi chú', async () => {
    const cap = await ctxFor(CAPTAIN, DOM);
    const token = tokenOf((await sheet.connectSheet(cap)).script);
    const r = await sheet.receiveSheet(token, payload(-940), NOW);
    expect(r).toMatchObject({ balance: -940, outstanding: 315 });
    const mem = await ctxFor(MEMBER, DOM);
    const v = (await fund.fundView(mem)).sheet!;
    expect(v.mine).toBe('Quang Còi');
    expect(v.book!.debts).toMatchObject([{ nick: 'Quang Còi', total: 315 }]);
    expect(JSON.stringify(v)).not.toContain('ghi chú riêng');
    await expectStatus(fund.addManualEntry(cap, { kind: 'in', amount: 1000, date: '2026-10-01', note: 'x' }), 409);
    await expectStatus(fund.setDues(cap, '2026-12', 'p9', true), 409);
    await expectStatus(payment.requestDues(cap, { month: '2026-12' }), 409);
    expect(await payment.myPayments(mem)).toEqual([]);

    // sheet hỏng (số dư không khớp): giữ bản cũ, báo lỗi cho đội trưởng
    await expectStatus(sheet.receiveSheet(token, payload(-1), NOW), 422);
    expect((await fund.fundView(cap)).sheet).toMatchObject({ error: expect.stringContaining('Số dư'), book: { balance: -940 } });
    expect((await fund.fundView(mem)).sheet!.error).toBeNull();
  });

  it('ngắt kết nối thì dùng lại sổ của app', async () => {
    const cap = await ctxFor(CAPTAIN, DOM);
    await sheet.disconnectSheet(cap);
    expect((await fund.fundView(cap)).sheet).toBeNull();
    const e = await fund.addManualEntry(cap, { kind: 'in', amount: 1000, date: '2026-10-01', note: 'thử' });
    await fund.deleteManualEntry(cap, e.id);
  });
});
