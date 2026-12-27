import { NextRequest, NextResponse } from 'next/server';
import { verifyAppPin } from '@/lib/auth';
import { fetchDashboardData, runLiveSync } from '@/lib/syncEngine';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;
  try {
    const result = await runLiveSync('WEB_APP', 'vercel-ui');
    const dashboard = await fetchDashboardData();
    return NextResponse.json({ ...result, dashboard });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Sync gagal' },
      { status: 500 }
    );
  }
}
