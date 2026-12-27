import { NextRequest, NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/auth';
import { runLiveSync } from '@/lib/syncEngine';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const denied = verifyCronAuth(req);
  if (denied) return denied;
  try {
    const result = await runLiveSync('VERCEL_CRON', 'cron-bot');
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Cron sync gagal' },
      { status: 500 }
    );
  }
}
