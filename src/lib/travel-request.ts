import { z } from 'zod';
import { addressInput } from './address-search';
import { MAX_WAYPOINTS } from './road-provider';
import { tollClass } from './trip';

// Only data needed for the providers. Never accept a URL, an API key or a member id.
const place = z.string().trim().min(1).max(250).regex(/^[^\p{Cc}]+$/u);
export const travelRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('address'), input: addressInput }).strict(),
  z.object({ action: z.literal('origins'), addresses: z.array(place).min(1).max(20) }).strict(),
  z.object({
    action: z.literal('road'), origin: place, destination: place,
    waypoints: z.array(place).max(MAX_WAYPOINTS),
    tollClass: tollClass.optional(),
  }).strict(),
  z.object({ action: z.literal('catalog') }).strict(),
  z.object({ action: z.literal('attraction'), label: place }).strict(),
  z.object({ action: z.literal('prices') }).strict(),
]);

export type TravelRequest = z.infer<typeof travelRequest>;
