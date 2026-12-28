import { arrivalSpot, lookupPlaces, lookupTour, matchPollPlace, searchDestination, type AddressMatch } from './destination-address';
import { recommendedPlace } from './places';

export async function searchPollDestination(place: string, signal: AbortSignal): Promise<AddressMatch & { label: string }> {
  const query = place.trim().replace(/\s+/g, ' ');
  if (query.length < 2 || query.length > 250 || /:\/\/|@|\d{7,}/.test(query))
    return { address: '', label: query, candidates: [] };
  const choice = recommendedPlace(query) ?? await lookupTour(query, signal);
  if (choice) return { ...await searchDestination(choice, signal), label: arrivalSpot(choice) };
  if (query.length > 100) return { address: '', label: query, candidates: [] };
  return matchPollPlace(query, await lookupPlaces(query, signal));
}
