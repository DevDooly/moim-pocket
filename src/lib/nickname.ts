import type { Prisma } from '@prisma/client';
import { z } from 'zod';

export const nickname = z.string().trim().min(1).max(20).regex(/^[\p{L}\p{N} _.-]+$/u);

export async function nicknameTaken(tx: Prisma.TransactionClient, name: string, except?: string) {
  const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const key = normalize(name);
  const rows = await tx.member.findMany({ select: { id: true, name: true } });
  return rows.some(row => row.id !== except && normalize(row.name) === key);
}
