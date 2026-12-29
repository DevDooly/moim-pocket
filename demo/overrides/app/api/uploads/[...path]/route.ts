import { NextRequest } from 'next/server';
import { findFileKey, isUploadKey, serveObject } from '@/lib/storage';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: segments } = await context.params;
    if (segments.length === 1) {
      const key = await findFileKey(segments[0]);
      return key ? serveObject(key) : new Response('File Not Found', { status: 404 });
    }
    if (segments.some(segment => !segment || segment === '.' || segment === '..' || /[\/\\]/.test(segment))) {
      return new Response('File Not Found', { status: 404 });
    }
    const key = segments.join('/');
    return isUploadKey(key) ? serveObject(key) : new Response('File Not Found', { status: 404 });
  } catch (error) {
    console.error('R2 upload serve failed:', error);
    return new Response('파일을 불러오지 못했습니다.', { status: 500 });
  }
}
