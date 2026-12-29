import { NextRequest } from 'next/server';
import { findFileKey, serveObject } from '@/lib/storage';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await context.params;
    const key = await findFileKey(filename);
    return key ? serveObject(key) : new Response('File Not Found', { status: 404 });
  } catch (error) {
    console.error('R2 file serve failed:', error);
    return new Response('파일을 불러오지 못했습니다.', { status: 500 });
  }
}
