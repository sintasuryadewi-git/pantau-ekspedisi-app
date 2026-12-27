import { NextRequest, NextResponse } from 'next/server';
import { verifyAppPin } from '@/lib/auth';
import { fetchDashboardData } from '@/lib/syncEngine';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;
  try {
    const data = await fetchDashboardData();
    return NextResponse.json({ ok: true, data });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Gagal memuat dashboard' },
      { status: 500 }
    );
  }
}
