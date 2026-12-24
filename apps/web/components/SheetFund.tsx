'use client';

import { useState } from 'react';
import { dm, money, monthLabel } from '@san7/core';
import { useTeam } from './TeamContext';
import { connectSheetAction, disconnectSheetAction } from '@/app/actions';
import type { SheetView } from '@/server/services/sheet';

const k = (n: number) => money(n * 1000);
const at = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const why = (d: { dues: { month: string }[]; games: { date: string }[]; advance: number }) =>
  [d.dues.length && `Quỹ ${d.dues.map((x) => monthLabel(x.month)).join(', ')}`, d.games.length && `trận ${d.games.map((x) => dm(x.date)).join(', ')}`, d.advance && `đã đưa trước ${k(d.advance)}`].filter(Boolean).join(' · ');

/** Tab Quỹ khi sổ gốc là Google Sheet: chỉ đọc, giống nhau cho đội trưởng và thành viên. */
export function SheetFund({ sheet }: { sheet: SheetView }) {
  const { canEdit } = useTeam();
  const [all, setAll] = useState(false);
  const b = sheet.book;
  if (!b) return null;
  const mine = sheet.mine ? b.debts.find((d) => d.nick === sheet.mine) : undefined;
  const quy = b.members.filter((m) => m.type === 'quy');
  const debts = b.debts.filter((d) => d.total > 0).sort((x, y) => y.total - x.total);
  return (
    <>
      <div className="tiles">
        <div className="tile hl"><div className="k">Số dư quỹ</div><div className="v">{k(b.balance)}</div><div className="s">Theo Google Sheet, cập nhật {at(sheet.syncedAt!)}</div></div>
        <div className="tile"><div className="k">Còn phải thu</div><div className="v">{k(b.outstanding)}</div><div className="s">{debts.length} người đang nợ</div></div>
        <div className="tile"><div className="k">Khi thu đủ</div><div className="v">{k(b.balance + b.outstanding)}</div></div>
        {sheet.mine && <div className="tile"><div className="k">Bạn còn nợ</div><div className="v">{k(Math.max(0, mine?.total ?? 0))}</div><div className="s">{mine && mine.total > 0 ? why(mine) : 'Bạn đã đóng đủ'}</div></div>}
      </div>
      <div className="grid2">
        <div className="panel">
          <h3 className="st">Ai đang nợ</h3>
          <div className="twrap">
            {debts.length ? (
              <table className="tbl">
                <thead><tr><th>Thành viên</th><th>Khoản</th><th>Còn nợ</th></tr></thead>
                <tbody>{debts.map((d) => <tr key={d.nick}><td>{d.nick}</td><td style={{ whiteSpace: 'normal' }}>{why(d)}</td><td className="money-out">{k(d.total)}</td></tr>)}</tbody>
              </table>
            ) : <div className="empty-list">Không ai nợ.</div>}
          </div>
        </div>
        <div className="panel">
          <h3 className="st">Tiền từng trận</h3>
          <div className="twrap">
            <table className="tbl">
              <thead><tr><th>Ngày</th><th>Trận</th><th>Chi</th><th>Đã thu</th><th>Còn thu</th></tr></thead>
              <tbody>{b.matches.map((m, i) => <tr key={i}><td>{dm(m.date)}</td><td>{m.kind === 'Nội bộ' ? <span className="chip int">Nội bộ</span> : m.opponent ? `vs ${m.opponent}` : m.kind}</td><td className="money-out">{k(-m.cost)}</td><td className="money-in">{k(m.paid)}</td><td>{m.owe ? k(m.owe) : ''}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="panel">
        <h3 className="st">Đóng quỹ tháng</h3>
        <div className="twrap">
          <table className="tbl dues">
            <thead><tr><th>Thành viên</th>{b.dues.map((d) => <th key={d.month}>{monthLabel(d.month)}</th>)}</tr></thead>
            <tbody>{quy.map((m) => <tr key={m.nick}><td>{m.nick}</td>{b.dues.map((d) => { const v = d.paid[m.nick]; return <td key={d.month}>{v === undefined ? '' : v ? k(v) : 'Miễn'}</td>; })}</tr>)}</tbody>
          </table>
        </div>
      </div>
      <div className="panel">
        <h3 className="st">Sổ thu chi</h3>
        <div className="twrap">
          <table className="tbl ledger">
            <thead><tr><th>Ngày</th><th>Nội dung</th><th>Nguồn</th><th>Số tiền</th></tr></thead>
            <tbody>{(all ? b.ledger : b.ledger.slice(0, 20)).map((x, i) => <tr key={i}><td>{dm(x.date)}</td><td style={{ whiteSpace: 'normal', minWidth: 160 }}>{x.text}</td><td><span className="chip">{x.cat}</span></td><td className={`amt ${x.amount >= 0 ? 'money-in' : 'money-out'}`}>{x.amount >= 0 ? '+' : ''}{k(x.amount)}</td></tr>)}</tbody>
          </table>
        </div>
        {!all && b.ledger.length > 20 && <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => setAll(true)}>Xem cả {b.ledger.length} khoản</button>}
      </div>
      {!canEdit && <p className="hint">Số liệu lấy từ sổ của đội trưởng. Thấy sai thì báo đội trưởng sửa trong sheet.</p>}
    </>
  );
}

/** Đội trưởng nối / ngắt Google Sheet. Mã chỉ hiện một lần, tạo lại thì mã cũ hết hiệu lực. */
export function SheetConnect({ sheet }: { sheet: SheetView | null }) {
  const { act, teamId, toast } = useTeam();
  const [script, setScript] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const make = async () => {
    const r = await act(() => connectSheetAction(teamId));
    if (r) setScript(r.script);
  };
  const copy = () => navigator.clipboard.writeText(script ?? '').then(() => toast('Đã chép đoạn mã'), () => toast('Chưa chép được, hãy chọn hết rồi chép tay'));
  return (
    <div className="panel" id="sheetLink">
      <h3 className="st">Sổ gốc trên Google Sheet</h3>
      {sheet?.error && <p className="money-out" role="alert">Lần gửi gần nhất chưa đọc được: {sheet.error}{sheet.syncedAt && '. App đang hiện bản đọc được trước đó.'}</p>}
      <p>{sheet?.syncedAt ? `Đang nối. Lần cập nhật gần nhất ${at(sheet.syncedAt)}.` : sheet ? 'Đã tạo mã, đang chờ sheet gửi số liệu lần đầu.' : 'Nối sheet thì tab Quỹ lấy hết số liệu từ sheet và không ghi tiền trên app nữa. Số liệu cũ của app vẫn được giữ.'}</p>
      {script && (
        <>
          <ol>
            <li>Mở Google Sheet, chọn Tiện ích mở rộng, Apps Script.</li>
            <li>Xoá hết mã có sẵn, dán đoạn dưới đây, rồi lưu.</li>
            <li>Chọn hàm <b>caiDat</b>, bấm Chạy và cho phép. Từ đó app tự cập nhật trong khoảng 5 phút sau khi sheet đổi.</li>
          </ol>
          <div className="field"><label htmlFor="sheetScript">Đoạn mã (chỉ hiện một lần, đừng gửi cho người khác)</label><textarea id="sheetScript" readOnly rows={8} value={script} onFocus={(e) => e.currentTarget.select()} /></div>
        </>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {script ? <button type="button" className="btn primary" onClick={copy}>Chép đoạn mã</button> : <button type="button" className={sheet ? 'btn' : 'btn primary'} onClick={make}>{sheet ? 'Tạo mã mới' : 'Nối Google Sheet'}</button>}
        {sheet && <button type="button" className="btn ghost" onClick={() => {
          if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 2500); return; }
          void act(() => disconnectSheetAction(teamId), 'Đã ngắt, tab Quỹ dùng lại số liệu của app').then(() => { setScript(null); setArmed(false); });
        }}>{armed ? 'Xác nhận ngắt' : 'Ngắt kết nối'}</button>}
      </div>
    </div>
  );
}
