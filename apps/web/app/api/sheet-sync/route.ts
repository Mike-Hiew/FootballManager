import type { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { handle } from '@/server/http';
import { now } from '@/server/clock';
import { invalid } from '@/server/errors';
import { receiveSheet } from '@/server/services/sheet';

export const maxDuration = 30;
const MAX_BYTES = 2_000_000;

/** Apps Script trong Google Sheet gọi khi sổ thu chi đổi; xác thực bằng mã riêng của từng đội. */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const raw = await req.text();
    if (raw.length > MAX_BYTES) throw invalid('Sheet quá lớn');
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw invalid('Dữ liệu sheet không đúng dạng');
    }
    const r = await receiveSheet(token, body, now());
    revalidatePath('/t/[teamId]', 'layout');
    return r;
  });
}
