import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { albumPrefix, getBucket, imageKind, MAX_IMAGE_BYTES, photoUrl, uploadFormData } from '@/lib/storage';

export async function POST(req: NextRequest) {
  const uploadedKeys: string[] = [];
  try {
    const formData = await uploadFormData(req);
    const entries = [...formData.getAll('files'), ...formData.getAll('file')];
    const targets = entries.filter((value): value is File => value instanceof File);
    if (targets.length === 0) {
      return NextResponse.json({ error: '업로드할 파일이 없습니다.' }, { status: 400 });
    }
    if (targets.length > 10 || targets.some(file => file.size === 0 || file.size > MAX_IMAGE_BYTES)) {
      return NextResponse.json({ error: '이미지는 한 번에 10개, 파일당 10MB까지 업로드할 수 있습니다.' }, { status: 413 });
    }

    let prefix = 'attachments/';
    const albumId = formData.get('albumId');
    const albumTitle = formData.get('albumTitle');
    if (typeof albumId === 'string' && albumId) {
      const album = await prisma.album.findUnique({ where: { id: albumId } });
      if (!album) return NextResponse.json({ error: '앨범을 찾을 수 없습니다.' }, { status: 404 });
      prefix = albumPrefix(album.id);
    } else if (typeof albumTitle === 'string' && albumTitle) {
      const album = await prisma.album.findFirst({ where: { title: albumTitle }, orderBy: { createdAt: 'asc' } });
      if (!album) return NextResponse.json({ error: '사진을 올릴 앨범을 먼저 만들어주세요.' }, { status: 404 });
      prefix = albumPrefix(album.id);
    }

    const validated = await Promise.all(targets.map(async file => {
      const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      return { file, kind: imageKind(header) };
    }));
    if (validated.some(item => !item.kind)) {
      return NextResponse.json({ error: 'JPG·PNG·GIF·WebP 이미지 파일을 선택해주세요.' }, { status: 415 });
    }

    const bucket = getBucket();
    const urls: string[] = [];
    for (const { file, kind } of validated) {
      const key = prefix + crypto.randomUUID() + kind!.extension;
      await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: kind!.type } });
      uploadedKeys.push(key);
      urls.push(photoUrl(key));
    }
    return NextResponse.json({ ok: true, url: urls[0], urls });
  } catch (error) {
    if (uploadedKeys.length) {
      await getBucket().delete(uploadedKeys).catch(cleanupError => console.error('Partial upload cleanup failed:', cleanupError));
    }
    if (error instanceof RangeError || error instanceof TypeError) {
      return NextResponse.json({ error: error.message }, { status: error instanceof RangeError ? 413 : 400 });
    }
    console.error('R2 upload failed:', error);
    return NextResponse.json({ error: '파일 업로드에 실패했습니다.' }, { status: 500 });
  }
}
