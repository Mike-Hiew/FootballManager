import { createHash, randomBytes } from 'node:crypto';

export const newToken = () => randomBytes(32).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const ALPHA = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** Mã mời 6 ký tự a–z0–9 (BRD 3.1). */
export function inviteCode(): string {
  const b = randomBytes(6);
  return Array.from(b, (x) => ALPHA[x % ALPHA.length]).join('');
}

const EASY = 'abcdefghjkmnpqrstuvwxyz23456789';
/** Mật khẩu tạm 8 ký tự dễ đọc (bỏ 0/o, 1/l/i) để ĐT đọc/nhắn cho thành viên. */
export function tempPassword(): string {
  return Array.from(randomBytes(8), (x) => EASY[x % EASY.length]).join('');
}
