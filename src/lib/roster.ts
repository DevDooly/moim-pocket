import { prisma } from './prisma';

// Once linked, the separate login is no longer a participant. Keep the row
// itself intact for receipts, past responses and settlement snapshots.
export const activeParticipant = { isActive: true, treasurerFor: null };

export async function linkedLogins(db: Pick<typeof prisma, 'treasurerLink'> = prisma) {
  const links = await db.treasurerLink.findMany({ select: { adminId: true, memberId: true } });
  return new Map(links.map(({ adminId, memberId }) => [adminId, memberId]));
}

// Keep pre-link responses visible without giving the login a second vote or seat.
// In finished records a lone historical response still counts as originally cast.
export function previousResponders(
  links: Map<string, string>, responses: { memberId: string }[], finished: boolean,
) {
  const responded = new Set(responses.map((r) => r.memberId));
  return new Set([...links].filter(([, member]) => !finished || responded.has(member)).map(([id]) => id));
}

export async function canParticipate(id: unknown) {
  return typeof id === 'string' && !!(await prisma.member.findUnique({
    where: { id, ...activeParticipant },
    select: { id: true },
  }));
}
