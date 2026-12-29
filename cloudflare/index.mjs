import { WorkerEntrypoint } from 'cloudflare:workers';
import { travelLookup } from './travel.mjs';

export { default } from './worker.mjs';

// Bound by name only. No public route or access to the general proxy from the demo.
export class Travel extends WorkerEntrypoint {
  lookup(input) {
    return travelLookup(this.env, input);
  }
}
