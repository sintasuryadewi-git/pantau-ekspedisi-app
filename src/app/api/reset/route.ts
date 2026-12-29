import { NextRequest, NextResponse } from 'next/server';
import { verifyAppPin } from '@/lib/auth';
import { fetchDashboardData, resetAllData } from '@/lib/syncEngine';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;
  try {
    const body = (await req.json().catch(() => ({}))) as { includeLog?: boolean };
    const result = await resetAllData(Boolean(body?.includeLog));
    const dashboard = await fetchDashboardData();
    return NextResponse.json({ ...result, dashboard });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Reset data gagal' },
      { status: 500 }
    );
  }
}
