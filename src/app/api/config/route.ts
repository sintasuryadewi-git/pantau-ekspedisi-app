import { NextRequest, NextResponse } from 'next/server';
import { verifyAppPin } from '@/lib/auth';
import { TOGGLE_KEYS, ToggleKey } from '@/lib/constants';
import { toggleConfig } from '@/lib/syncEngine';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as { key?: string; value?: boolean };
    const key = String(body?.key || '') as ToggleKey;
    if (!TOGGLE_KEYS.includes(key)) {
      return NextResponse.json({ ok: false, error: 'Key konfigurasi tidak valid.' }, { status: 400 });
    }
    const dashboard = await toggleConfig(key, Boolean(body?.value));
    return NextResponse.json({ ok: true, dashboard });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Gagal mengubah config' },
      { status: 500 }
    );
  }
}
