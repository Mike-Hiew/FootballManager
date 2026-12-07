'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { changePasswordAction, logoutAction, setMemberPasswordAction } from '@/app/actions';
import { Modal } from './ui';

/** Form mật khẩu mới + nhập lại; dùng chung cho popup bắt buộc và nút Đổi mật khẩu ở Của tôi. */
function PasswordForm({ id, intro, onDone, secondary }: { id: string; intro: string; onDone: () => void; secondary: React.ReactNode }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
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
    onDone();
  };
  return (
    <form onSubmit={submit} id={id}>
      <p className="muted" style={{ marginTop: 0 }}>{intro}</p>
      <div className="field">
        <label htmlFor={`${id}-npw`}>Mật khẩu mới</label>
        <input id={`${id}-npw`} name="password" type="password" autoComplete="new-password" required autoFocus />
      </div>
      <div className="field">
        <label htmlFor={`${id}-npw2`}>Nhập lại mật khẩu mới</label>
        <input id={`${id}-npw2`} name="confirm" type="password" autoComplete="new-password" required />
      </div>
      <div className="err" role="alert">{err}</div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
        {secondary}
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Đổi mật khẩu'}</button>
      </div>
    </form>
  );
}

/**
 * Popup bắt buộc đổi mật khẩu khi đăng nhập bằng mật khẩu ĐT/admin đặt hộ.
 * Không đóng được; chỉ có thể đổi xong hoặc đăng xuất.
 */
export function ForceChangePassword() {
  const router = useRouter();
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <Modal title="Đổi mật khẩu" locked onClose={() => {}} wide={420}>
      <PasswordForm
        id="forcePw"
        intro="Mật khẩu của bạn vừa được đội trưởng (hoặc quản trị viên) đặt lại. Hãy đặt mật khẩu mới của riêng bạn để tiếp tục."
        onDone={() => { setDone(true); router.refresh(); }}
        secondary={<button type="button" className="btn ghost" onClick={() => logoutAction()}>Đăng xuất</button>}
      />
    </Modal>
  );
}

/** Nút Đổi mật khẩu ở màn Của tôi — không cần nhập mật khẩu cũ. */
export function ChangePasswordButton({ className = 'btn sm', onDone }: { className?: string; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>Đổi mật khẩu</button>
      {open && (
        <Modal title="Đổi mật khẩu" onClose={() => setOpen(false)} wide={420}>
          <PasswordForm
            id="changePw"
            intro="Đặt mật khẩu mới cho tài khoản của bạn. Các thiết bị khác sẽ bị đăng xuất."
            onDone={() => { setOpen(false); onDone?.(); }}
            secondary={<button type="button" className="btn" onClick={() => setOpen(false)}>Huỷ</button>}
          />
        </Modal>
      )}
    </>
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
