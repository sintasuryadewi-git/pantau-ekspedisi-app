import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validasi PIN akses aplikasi jika APP_ACCESS_PIN diset di Environment Variables Vercel.
 * Jika APP_ACCESS_PIN kosong, akses terbuka tanpa PIN.
 */
export function verifyAppPin(req: NextRequest): NextResponse | null {
  const requiredPin = (process.env.APP_ACCESS_PIN || '').trim();
  if (!requiredPin) return null;

  const provided = (req.headers.get('x-app-pin') || '').trim();
  if (!provided || !safeEqual(provided, requiredPin)) {
    return NextResponse.json(
      { ok: false, error: 'PIN akses diperlukan atau tidak cocok.', code: 'PIN_REQUIRED' },
      { status: 401 }
    );
  }
  return null;
}

/**
 * Validasi token untuk endpoint Vercel Cron (/api/cron).
 */
export function verifyCronAuth(req: NextRequest): NextResponse | null {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: 'CRON_SECRET belum diset di Environment Variables Vercel.' },
      { status: 500 }
    );
  }
  const authHeader = (req.headers.get('authorization') || '').trim();
  const expected = `Bearer ${secret}`;
  if (!safeEqual(authHeader, expected)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  return null;
}
