import { arrivalSpot, lookupPlaces, matchPollPlace, searchDestination } from './destination-address';
import { recommendedPlace } from './places';

export async function searchPollDestination(place: string, signal: AbortSignal) {
  const query = place.trim().replace(/\s+/g, ' ');
  const choice = recommendedPlace(query);
  if (choice) return { ...await searchDestination(choice, signal), label: arrivalSpot(choice) };
  if (query.length < 2 || query.length > 100 || /:\/\/|@|\d{7,}/.test(query))
    return { address: '', label: query, candidates: [] };
  return matchPollPlace(query, await lookupPlaces(query, signal));
}
