import { env } from 'cloudflare:workers';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_ZIP_BYTES = 20 * 1024 * 1024;
export const MAX_ZIP_PHOTOS = 100;

export function getBucket(): R2Bucket {
  if (!env.BUCKET) throw new Error('R2 BUCKET binding is unavailable.');
  return env.BUCKET;
}

export function sanitizeFolderName(name: string): string {
  return name.trim().replace(/[\/\\:*?"<>|]/g, '_').replace(/\s+/g, '_').slice(0, 80) || '기본_앨범';
}

export function albumPrefix(albumId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(albumId)) throw new Error('Invalid album ID.');
  return 'albums/' + albumId + '/';
}

export function isUploadKey(key: string): boolean {
  const segments = key.split('/');
  return segments.length >= 2 &&
    (segments[0] === 'attachments' || segments[0] === 'albums') &&
    segments.every(segment => segment !== '' && segment !== '.' && segment !== '..' && !segment.includes('\\'));
}

export function photoUrl(key: string): string {
  if (!isUploadKey(key)) throw new Error('Invalid upload key.');
  return '/api/uploads/' + key.split('/').map(encodeURIComponent).join('/');
}

export function keyFromPhotoUrl(url: string): string | null {
  if (!url.startsWith('/api/uploads/')) return null;
  try {
    const segments = url.slice('/api/uploads/'.length).split('/').map(decodeURIComponent);
    if (segments.some(segment => segment.includes('/') || segment.includes('\\'))) return null;
    const key = segments.join('/');
    return isUploadKey(key) ? key : null;
  } catch {
    return null;
  }
}

export async function findFileKey(filename: string): Promise<string | null> {
  if (!filename || filename === '.' || filename === '..' || /[\/\\]/.test(filename)) return null;
  const bucket = getBucket();
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ cursor, limit: 1000 });
    const object = page.objects.find(item => isUploadKey(item.key) && item.key.split('/').at(-1) === filename);
    if (object) return object.key;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return null;
}

export function imageKind(bytes: Uint8Array): { type: string; extension: string } | null {
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) {
    return { type: 'image/png', extension: '.png' };
  }
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    return { type: 'image/jpeg', extension: '.jpg' };
  }
  const prefix = new TextDecoder().decode(bytes);
  if (prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a')) {
    return { type: 'image/gif', extension: '.gif' };
  }
  if (bytes.length >= 12 && prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WEBP') {
    return { type: 'image/webp', extension: '.webp' };
  }
  return null;
}

export async function serveObject(key: string): Promise<Response> {
  if (!isUploadKey(key)) return new Response('File Not Found', { status: 404 });
  const object = await getBucket().get(key);
  if (!object) return new Response('File Not Found', { status: 404 });
  const headers = new Headers();
  headers.set('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream');
  headers.set('ETag', object.httpEtag);
  headers.set('Cache-Control', 'private, max-age=300');
  headers.set('X-Content-Type-Options', 'nosniff');
  // Workers R2 and DOM types describe the same runtime byte stream.
  return new Response(object.body as unknown as ReadableStream<Uint8Array>, { headers });
}

export async function uploadFormData(request: Request): Promise<FormData> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_UPLOAD_BYTES) throw new RangeError('한 번에 최대 12MB까지 업로드할 수 있습니다.');
  const reader = request.body?.getReader();
  if (!reader) throw new TypeError('업로드할 파일이 없습니다.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.byteLength;
    if (size > MAX_UPLOAD_BYTES) {
      await reader.cancel();
      throw new RangeError('한 번에 최대 12MB까지 업로드할 수 있습니다.');
    }
    chunks.push(result.value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, { headers: { 'Content-Type': request.headers.get('content-type') || '' } }).formData();
}
