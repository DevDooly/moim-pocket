import { NextRequest, NextResponse } from 'next/server';
import JSZip from 'jszip';
import { prisma } from '@/lib/prisma';
import { getBucket, keyFromPhotoUrl, MAX_ZIP_BYTES, MAX_ZIP_PHOTOS, sanitizeFolderName } from '@/lib/storage';

export async function GET(req: NextRequest) {
  try {
    const albumId = new URL(req.url).searchParams.get('albumId');
    if (!albumId) return NextResponse.json({ error: '앨범 ID가 필요합니다.' }, { status: 400 });
    const album = await prisma.album.findUnique({
      where: { id: albumId },
      include: { photos: { orderBy: { createdAt: 'asc' } } },
    });
    if (!album) return NextResponse.json({ error: '앨범을 찾을 수 없습니다.' }, { status: 404 });
    if (album.photos.length > MAX_ZIP_PHOTOS) {
      return NextResponse.json({ error: 'ZIP은 한 번에 사진 100개까지 내려받을 수 있습니다.' }, { status: 413 });
    }

    const bucket = getBucket();
    const files: { key: string; size: number }[] = [];
    let totalBytes = 0;
    for (const photo of album.photos) {
      const key = keyFromPhotoUrl(photo.url);
      const object = key ? await bucket.head(key) : null;
      if (!key || !object) {
        return NextResponse.json({ error: '일부 사진 파일을 찾을 수 없습니다. 앨범을 확인해주세요.' }, { status: 409 });
      }
      totalBytes += object.size;
      if (totalBytes > MAX_ZIP_BYTES) {
        return NextResponse.json({ error: 'ZIP은 원본 합계 20MB까지 내려받을 수 있습니다. 사진을 개별 다운로드해주세요.' }, { status: 413 });
      }
      files.push({ key, size: object.size });
    }

    const zip = new JSZip();
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      const object = await bucket.get(file.key);
      if (!object || object.size !== file.size) {
        return NextResponse.json({ error: '사진이 변경됐습니다. 다시 내려받아주세요.' }, { status: 409 });
      }
      const name = file.key.split('/').at(-1)!;
      zip.file(String(index + 1).padStart(3, '0') + '_' + name, await object.arrayBuffer());
    }
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
    const title = sanitizeFolderName(album.title);
    return new NextResponse(new Uint8Array(bytes).buffer, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="album.zip"; filename*=UTF-8\'\'' + encodeURIComponent(title + '.zip'),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('R2 album ZIP failed:', error);
    return NextResponse.json({ error: 'ZIP 파일 생성에 실패했습니다.' }, { status: 500 });
  }
}
