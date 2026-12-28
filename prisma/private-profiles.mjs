import { PrismaClient } from '@prisma/client';

// Legacy records predate nicknames. An empty credential marks a migrated account
// that must sign in as treasurer or receive a temporary PIN from the treasurer.
const prisma = new PrismaClient();
try {
  await prisma.$transaction(async tx => {
    // Deleted accounts intentionally have no credential and must stay anonymous.
    const legacy = await tx.member.findMany({ where: { credential: null, role: { not: 'DELETED' } }, orderBy: { joinedAt: 'asc' } });
    if (!legacy.length) return;
    const taken = new Set((await tx.member.findMany({ select: { name: true } })).map(m => m.name));
    let number = 1;
    for (const member of legacy) {
      const label = member.role === 'ADMIN' ? '총무' : '모임원';
      let nickname = label;
      while (taken.has(nickname)) nickname = label + ' ' + number++;
      taken.add(nickname);
      await tx.member.update({
        where: { id: member.id },
        data: {
          name: nickname,
          credential: { create: {} },
          contact: {
            upsert: {
              create: { realName: member.name, phone: '', address: '', region: '', account: '', bank: '', holder: '' },
              update: { realName: member.name, version: { increment: 1 } },
            },
          },
        },
      });
    }
    console.log('기존 실명을 비공개 프로필로 이동했습니다.', legacy.length);
  });
} finally {
  await prisma.$disconnect();
}
