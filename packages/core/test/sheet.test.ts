import { describe, expect, it } from 'vitest';
import { matchNick, parseBook, sheetDate, sheetNum, SheetFormatError, type SheetInput } from '../src/sheet';

const H = ['Ngày', 'Loại trận', 'Đối thủ', 'Tiền sân', 'Nước', 'Chi khác', 'Đối thủ góp', 'Chi trận', 'Khách vãng lai (người)', 'Khách đã trả', 'Giá chốt (nếu có)', 'Giá mỗi người', 'Đã thu', 'Còn phải thu', 'Quỹ bù', 'An', 'Bình', 'Chi', 'Ghi chú'];
const book = (over: Partial<Record<string, SheetInput[string]>> = {}): SheetInput => ({
  'Tổng quan': [['Thu chi'], ['Số dư quỹ hiện tại', '', 'Còn phải thu'], ['-1.140', '', '482']],
  'Thành viên': [['Thành viên'], [], ['Biệt danh', 'Họ tên', 'Loại', 'Tên ở sheet cũ', 'Đã đưa trước'], ['An', 'Trần An', 'Quỹ', '(mới)', ''], ['Bình', 'Lê Bình', 'Đá lẻ', 'Bình Gấu, BG', 15], ['Chi', 'Ngô Chi', 'Đá lẻ', '', ''], [], ['Người cũ ít hoạt động'], ['', 'Ai Đó']],
  'Quỹ 2026': [['Biệt danh', 'Loại', 'Đóng quỹ từ', ...Array.from({ length: 12 }, (_, i) => `T${i + 1}`)], ['Mức đóng / tháng', '', '', ...Array(9).fill(''), 300, 300, 300], ['An', 'Quỹ', '10/2026', ...Array(9).fill(''), 300, '', '']],
  'Trận đấu': [
    ['Thu chi từng trận'], H,
    ['09/12/2026', 'Nội bộ', '', '1.060', '', '', '', '', '', '', '', '', '', '', '', 'Q', 75, 'T', ''],
    ['16/12/2026', 'Đá đối', 'FC X', '1.075', 40, '', 540, '', '', '', '', '', '', '', '', '', 60, 60, ''],
    ['23/12/2026', 'Nội bộ', '', 300, '', '', '', '', '', '', 67, '', '', '', '', '', 'x', '', ''],
  ],
  'Thu chi khác': [['Ngày', 'Thu / Chi', 'Hạng mục', 'Nội dung', 'Số tiền'], ['24/12/2026', 'Thu', 'Khác', 'Đưa trước', 15], ['20/12/2026', 'Chi', 'Bóng', 'Mua bóng', '215']],
  'Cài đặt': [['Mục', 'Giá trị'], ['Số dư đầu kỳ', 500], ['Nội bộ: đá lẻ thắng (T)', 60], ['Nội bộ: đá lẻ thua (B)', 75], ['Nội bộ: quỹ thua đóng thêm (Q)', 15]],
  ...over,
} as SheetInput);

describe('Sổ thu chi Google Sheet', () => {
  it('đọc số và ngày cả dạng thô lẫn định dạng kiểu Việt', () => {
    expect([sheetNum('1.060'), sheetNum('-'), sheetNum('−616'), sheetNum(82), sheetNum('1,5'), sheetNum('')]).toEqual([1060, 0, -616, 82, 1.5, 0]);
    expect([sheetDate('25/03/2026'), sheetDate('12/2026'), sheetDate(46380), sheetDate('2026-12-24T17:00'), sheetDate('Tổng')]).toEqual(['2026-03-25', '2026-12-01', '2026-12-24', '2026-12-24', null]);
  });

  it('số dư, công nợ theo luật thắng thua, đưa trước và quỹ tháng cũ', () => {
    const b = parseBook(book(), '2026-12-24');
    // 500 + 300 quỹ + 75 + 120 + 15 − 1060 − 575 − 300 − 215
    expect(b.balance).toBe(-1140);
    expect(b.sheetBalance).toBe(b.balance);
    const d = Object.fromEntries(b.debts.map((x) => [x.nick, x]));
    expect(d.An).toMatchObject({ total: 615, dues: [{ month: '2026-11', amount: 300 }, { month: '2026-12', amount: 300 }], games: [{ date: '2026-12-09', amount: 15 }] });
    expect(d['Bình']).toMatchObject({ total: 52, advance: 15 });
    expect(d.Chi.total).toBe(60);
    expect(b.outstanding).toBe(727);
  });

  it('tháng chưa tới không tính nợ; 0 là được miễn', () => {
    expect(parseBook(book(), '2026-11-30').debts[0].dues.map((x) => x.month)).toEqual(['2026-11']);
    const q = book()['Quỹ 2026'].map((r) => [...r]);
    q[2][13] = 0;
    expect(parseBook(book({ 'Quỹ 2026': q }), '2026-11-30').debts[0].dues).toEqual([]);
  });

  it('thiếu trang hoặc thiếu cột thì báo lỗi, không trả số sai', () => {
    const { 'Trận đấu': _, ...rest } = book();
    expect(() => parseBook(rest, '2026-12-24')).toThrow(SheetFormatError);
    expect(() => parseBook(book({ 'Thu chi khác': [['Ngày', 'Số tiền']] }), '2026-12-24')).toThrow(/Thu chi khác/);
  });

  it('ghép tên bỏ dấu, theo biệt danh trước rồi họ tên và tên cũ', () => {
    const ms = parseBook(book(), '2026-12-24').members;
    expect([matchNick(ms, ['binh']), matchNick(ms, ['???', 'TRAN AN']), matchNick(ms, ['b.g']), matchNick(ms, ['Lạ'])]).toEqual(['Bình', 'An', 'Bình', null]);
  });
});
