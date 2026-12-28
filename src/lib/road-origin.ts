import { createHash } from 'node:crypto';

// Keep the address itself in MemberContact only. Changing a bank or phone field
// should not invalidate mileage the way a changed home address would.
export function homeTag(contact?: { memberId: string; address: string } | null) {
  if (!contact?.address.trim()) return undefined;
  return createHash('sha256')
    .update(JSON.stringify([contact.memberId, contact.address.trim()]))
    .digest('hex');
}

export function roadsEnabled() {
  return Boolean(process.env.KAKAO_REST_API_KEY?.trim());
}
