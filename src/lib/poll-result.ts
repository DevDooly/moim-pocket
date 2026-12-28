import { recommendedPlace } from './places';
import { previousResponders } from './roster';

type Option = { id: string; text: string; votes: { memberId: string }[] };
type Ballot = {
  options: Option[];
  isClosed: boolean;
  closesAt: Date | null;
  schedule: { eventId: string | null; isTravel: boolean } | null;
};

// Use identical eligibility and tally rules in the live list and the transaction
// that creates an event. A linked treasurer must not be counted twice.
export function pollResult(poll: Ballot, links: Map<string, string>, now = new Date()) {
  const isClosed = poll.isClosed || !!poll.closesAt && poll.closesAt <= now;
  const archived = previousResponders(links, poll.options.flatMap(o => o.votes), isClosed);
  const isTravel = poll.schedule?.isTravel ??
    new Set(poll.options.filter(o => recommendedPlace(o.text)).map(o => o.text.trim())).size >= 2;
  const winnerOptionIds: string[] = [];
  if (isClosed && isTravel) {
    let best = 0;
    for (const option of poll.options) {
      const count = option.votes.filter(v => !archived.has(v.memberId)).length;
      if (!count || count < best) continue;
      if (count > best) {
        best = count;
        winnerOptionIds.length = 0;
      }
      winnerOptionIds.push(option.id);
    }
  }
  return { archived, isClosed, isTravel, winnerOptionIds, scheduledEventId: poll.schedule?.eventId ?? null };
}
