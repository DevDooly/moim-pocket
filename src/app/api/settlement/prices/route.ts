import { NextRequest, NextResponse } from 'next/server';
import { forbidden, isAdmin } from '@/lib/admin';
import { travelPrices } from '@/lib/travel-services';

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return forbidden();
  return NextResponse.json(await travelPrices(), { headers: { 'Cache-Control': 'private, no-store' } });
}
