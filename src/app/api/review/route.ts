import { NextRequest, NextResponse } from 'next/server';
import { verifyAppPin } from '@/lib/auth';
import { fetchDashboardData, processReviewDecisions, ReviewDecision } from '@/lib/syncEngine';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as { decisions?: ReviewDecision[] };
    const decisions = Array.isArray(body?.decisions) ? body.decisions : [];
    const result = await processReviewDecisions(decisions, 'vercel-ui');
    const dashboard = await fetchDashboardData();
    return NextResponse.json({ ...result, dashboard });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Gagal memproses review' },
      { status: 500 }
    );
  }
}
