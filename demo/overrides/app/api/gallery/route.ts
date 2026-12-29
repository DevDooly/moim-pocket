import { forbidden, identity, isAdmin } from '@/lib/admin';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { albumPrefix, getBucket, keyFromPhotoUrl } from '@/lib/storage';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const albums = await prisma.album.findMany({
      include: {
        event: true,
        photos: { include: { uploader: true }, orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const events = await prisma.event.findMany({ orderBy: { startAt: 'desc' } });
    return NextResponse.json({
      albums: albums.map(album => ({ ...album, folderName: album.id })),
      events,
      galleryHostPath: 'Cloudflare R2',
      storageDescription: '업로드한 사진은 앨범 ID별 R2 객체로 저장됩니다.',
    });
  } catch (error) {
    console.error('Gallery GET failed:', error);
    return NextResponse.json({ error: '갤러리를 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action === 'create_album') {
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title) return NextResponse.json({ error: '앨범 제목을 입력해주세요.' }, { status: 400 });
      const album = await prisma.album.create({ data: { title, eventId: body.eventId || null } });
      return NextResponse.json({ ok: true, album });
    }

    if (body.action === 'add_photos') {
      const { albumId, uploaderId, urls, caption } = body;
      if (uploaderId !== identity(req)?.id) return forbidden();
      if (typeof albumId !== 'string' || typeof uploaderId !== 'string' ||
          !Array.isArray(urls) || urls.length === 0 || urls.length > 10 ||
          urls.some((url: unknown) => typeof url !== 'string')) {
        return NextResponse.json({ error: '앨범, 업로더 및 이미지 URL이 필요합니다.' }, { status: 400 });
      }
      const album = await prisma.album.findUnique({ where: { id: albumId } });
      const uploader = await prisma.member.findUnique({ where: { id: uploaderId } });
      if (!album || !uploader || !uploader.isActive) {
        return NextResponse.json({ error: '앨범 또는 업로더를 찾을 수 없습니다.' }, { status: 404 });
      }
      const prefix = albumPrefix(album.id);
      const uniqueUrls = [...new Set<string>(urls)];
      const keys = uniqueUrls.map(keyFromPhotoUrl);
      if (keys.some(key => !key || !key.startsWith(prefix))) {
        return NextResponse.json({ error: '이 앨범에 업로드한 이미지 URL을 사용해주세요.' }, { status: 400 });
      }
      const bucket = getBucket();
      for (const key of keys) {
        if (!(await bucket.head(key!))) {
          return NextResponse.json({ error: '업로드한 이미지 파일을 찾을 수 없습니다.' }, { status: 409 });
        }
      }
      const existing = await prisma.photo.findMany({
        where: { albumId, url: { in: uniqueUrls } },
        select: { url: true },
      });
      const existingUrls = new Set(existing.map(photo => photo.url));
      const addedUrls = uniqueUrls.filter(url => !existingUrls.has(url));
      if (addedUrls.length) {
        try {
          await prisma.photo.createMany({
            data: addedUrls.map(url => ({
              url, caption: typeof caption === 'string' ? caption : null, albumId, uploaderId,
            })),
          });
        } catch (error) {
          const retained = await prisma.photo.findMany({
            where: { url: { in: addedUrls } }, select: { url: true },
          });
          const retainedUrls = new Set(retained.map(photo => photo.url));
          const orphanKeys = addedUrls.filter(url => !retainedUrls.has(url)).map(keyFromPhotoUrl) as string[];
          if (orphanKeys.length) {
            await bucket.delete(orphanKeys).catch(cleanupError =>
              console.error('Photo registration cleanup failed:', cleanupError));
          }
          throw error;
        }
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 });
  } catch (error) {
    console.error('Gallery POST failed:', error);
    return NextResponse.json({ error: '갤러리 처리 중 오류가 발생했습니다.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const search = new URL(req.url).searchParams;
    const photoId = search.get('photoId');
    const albumId = search.get('albumId');

    if (photoId) {
      const photo = await prisma.photo.findUnique({ where: { id: photoId } });
      if (!photo) return NextResponse.json({ ok: true });
      if (!isAdmin(req) && photo.uploaderId !== identity(req)?.id) return forbidden();
      await prisma.photo.delete({ where: { id: photoId } });
      const key = keyFromPhotoUrl(photo.url);
      if (key) {
        try {
          await getBucket().delete(key);
        } catch (error) {
          console.error('Deleted photo R2 cleanup is pending:', error);
          return NextResponse.json({
            ok: true,
            cleanupPending: true,
            message: '사진 기록은 삭제했습니다. 저장 파일 정리는 완료되지 않았습니다.',
          });
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (albumId) {
      if (!isAdmin(req)) return forbidden();
      const prefix = albumPrefix(albumId);
      const album = await prisma.album.findUnique({ where: { id: albumId } });
      if (album) await prisma.album.delete({ where: { id: albumId } });
      const bucket = getBucket();
      let cursor: string | undefined;
      do {
        const page = await bucket.list({ prefix, cursor, limit: 1000 });
        if (page.objects.length) await bucket.delete(page.objects.map(object => object.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: '삭제 대상 ID가 필요합니다.' }, { status: 400 });
  } catch (error) {
    console.error('Gallery DELETE failed:', error);
    return NextResponse.json({ error: '삭제 또는 저장 파일 정리에 실패했습니다. 다시 시도해주세요.' }, { status: 500 });
  }
}
