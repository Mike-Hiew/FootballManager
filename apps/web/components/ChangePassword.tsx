'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { changePasswordAction, logoutAction, setMemberPasswordAction } from '@/app/actions';
import { Modal } from './ui';

/**
 * Popup bắt buộc đổi mật khẩu khi đăng nhập bằng mật khẩu ĐT/admin đặt hộ.
 * Không đóng được; chỉ có thể đổi xong hoặc đăng xuất.
 */
export function ForceChangePassword() {
  const router = useRouter();
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (done) return null;
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') ?? '');
    const confirm = String(f.get('confirm') ?? '');
    if (password !== confirm) return setErr('Mật khẩu nhập lại không khớp');
    setBusy(true);
    setErr('');
    const r = await changePasswordAction({ password, confirm });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setDone(true);
    router.refresh();
  };
  return (
    <Modal title="Đổi mật khẩu" locked onClose={() => {}} wide={420}>
      <form onSubmit={submit} id="forcePw">
        <p className="muted" style={{ marginTop: 0 }}>
          Mật khẩu của bạn vừa được đội trưởng (hoặc quản trị viên) đặt lại. Hãy đặt mật khẩu mới của riêng bạn để tiếp tục.
        </p>
        <div className="field">
          <label htmlFor="npw">Mật khẩu mới</label>
          <input id="npw" name="password" type="password" autoComplete="new-password" required autoFocus />
        </div>
        <div className="field">
          <label htmlFor="npw2">Nhập lại mật khẩu mới</label>
          <input id="npw2" name="confirm" type="password" autoComplete="new-password" required />
        </div>
        <div className="err" role="alert">{err}</div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn ghost" onClick={() => logoutAction()}>Đăng xuất</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Đổi mật khẩu'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** ĐT đặt lại mật khẩu cho thành viên: nhập mật khẩu hoặc để trống để tạo ngẫu nhiên, rồi chuyển cho người đó. */
export function SetMemberPasswordButton({ teamId, playerId, name }: { teamId: string; playerId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const close = () => {
    setOpen(false);
    setPw('');
    setResult(null);
    setErr('');
    setCopied(false);
  };
  const submit = async () => {
    setBusy(true);
    setErr('');
    const r = await setMemberPasswordAction(teamId, playerId, pw.trim() || null);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setResult(r.data.password);
  };
  return (
    <>
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>Đặt lại mật khẩu</button>
      {open && (
        <Modal
          title={`Đặt lại mật khẩu · ${name}`}
          onClose={close}
          wide={420}
          footer={
            result ? (
              <button type="button" className="btn primary" style={{ marginLeft: 'auto' }} onClick={close}>Xong</button>
            ) : (
              <>
                <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={close}>Huỷ</button>
                <button type="button" className="btn primary" disabled={busy} onClick={submit}>{busy ? 'Đang đặt…' : 'Đặt mật khẩu'}</button>
              </>
            )
          }
        >
          {result ? (
            <div id="setPwDone">
              <p style={{ marginTop: 0 }}>Mật khẩu mới của <b>{name}</b>:</p>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <code className="tempPw" style={{ fontSize: 18, padding: '6px 10px', border: '1px solid var(--line, #ccc)', borderRadius: 8, userSelect: 'all' }}>{result}</code>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => navigator.clipboard?.writeText(result).then(() => setCopied(true), () => {})}
                >
                  {copied ? 'Đã chép' : 'Chép'}
                </button>
              </div>
              <p className="muted">
                Gửi mật khẩu này cho {name}. Người đó đã bị đăng xuất khỏi mọi thiết bị; lần đầu đăng nhập bằng mật khẩu này sẽ phải đổi sang mật khẩu mới.
              </p>
            </div>
          ) : (
            <>
              <div className="field">
                <label htmlFor="setPw">Mật khẩu mới</label>
                <input id="setPw" type="text" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Để trống để tạo ngẫu nhiên" />
              </div>
              <p className="muted" style={{ marginBottom: 0 }}>Thành viên sẽ bị đăng xuất và phải đổi mật khẩu ở lần đăng nhập kế tiếp.</p>
              <div className="err" role="alert">{err}</div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
