import { NextRequest, NextResponse } from 'next/server';
import { verifyAppPin } from '@/lib/auth';
import { addMasterMappingRule, fetchMasters, NewMappingInput } from '@/lib/syncEngine';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;
  try {
    const data = await fetchMasters();
    return NextResponse.json({ ok: true, data });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Gagal memuat Master' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const denied = verifyAppPin(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as NewMappingInput;
    if (!body?.kodeCabang || !body?.vendorSumber || !body?.polaBayar || !body?.tabTarget || !body?.jenis) {
      return NextResponse.json(
        { ok: false, error: 'Cabang, Vendor, Pola Bayar, Tab Target, dan JENIS wajib diisi.' },
        { status: 400 }
      );
    }
    const result = await addMasterMappingRule(body);
    const updated = await fetchMasters();
    return NextResponse.json({ ok: true, result, data: updated });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Gagal menambah aturan mapping' },
      { status: 500 }
    );
  }
}
