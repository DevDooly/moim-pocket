import handler from 'vinext/server/fetch-handler';
import { withDemoSession } from '../lib/admin';
import { ensureDemoData } from '../lib/demo-data';
import { runWithDatabase } from '../lib/prisma';

export default {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    return runWithDatabase(async () => {
      if (new URL(request.url).pathname === '/api/auth' && request.method === 'POST') {
        await ensureDemoData();
      }
      return withDemoSession(request, () => handler.fetch(request, env, ctx));
    });
  },
};
