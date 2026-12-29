import { AsyncLocalStorage } from "node:async_hooks";
import { env } from 'cloudflare:workers';
import { PrismaD1 } from '@prisma/adapter-d1';
import { PrismaClient } from '@/generated/prisma/client';

export function getDatabase(): D1Database {
  if (!env.DB) {
    throw new Error('D1 DB binding is not configured.');
  }
  return env.DB;
}

const databaseContext = new AsyncLocalStorage<{ client?: PrismaClient }>();

export function runWithDatabase<T>(callback: () => T): T {
  return databaseContext.run({}, callback);
}

// Keep callers unchanged while creating the adapter inside its current request.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const context = databaseContext.getStore();
    if (!context) throw new Error("A database request context is required.");
    context.client ??= new PrismaClient({
      adapter: new PrismaD1(getDatabase()),
      log: ["error"],
    });
    // Prisma rejects interactive transactions on D1. Guard conflicting changes
    // across Worker instances. Unlike the live SQLite service, the public demo
    // cannot roll back a multi-query callback after a partial failure.
    if (property === '$transaction') {
      const client = context.client;
      return (work: ((db: PrismaClient) => Promise<unknown>) | Promise<unknown>[]) =>
        Array.isArray(work) ? Promise.all(work) : work(client);
    }
    const value = Reflect.get(context.client, property);
    return typeof value === "function" ? value.bind(context.client) : value;
  },
});

export async function withWriteLease(run: () => Promise<Response>) {
  const db = getDatabase();
  const owner = crypto.randomUUID();
  const lease = db.prepare(`
    INSERT INTO DemoWrite (id, owner, expires) VALUES (1, ?, unixepoch() + 30)
    ON CONFLICT(id) DO UPDATE SET owner = excluded.owner, expires = excluded.expires
    WHERE DemoWrite.expires <= unixepoch()
  `).bind(owner);
  for (let attempt = 0; attempt < 5; attempt++) {
    if ((await lease.run()).meta.changes) {
      try {
        return await run();
      } finally {
        await db.prepare('DELETE FROM DemoWrite WHERE owner = ?').bind(owner).run();
      }
    }
    await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
  }
  return Response.json({ error: '다른 체험자가 저장 중입니다. 잠시 후 다시 시도해 주세요.' }, { status: 409 });
}

export async function ensureGroupSetting() {
  const groupName = process.env.GROUP_NAME || '모임포켓';
  const monthlyFee = Number(process.env.MONTHLY_FEE || 30000);

  return prisma.groupSetting.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      groupName,
      bankAccount: '',
      monthlyFee,
      rulesMarkdown: '모임 회칙을 작성해주세요.',
      excelPassword: '',
    },
  });
}

export function publicSetting({ id, groupName, bankAccount, monthlyFee, rulesMarkdown }: import('@/generated/prisma/client').GroupSetting) {
  return { id, groupName, bankAccount, monthlyFee, rulesMarkdown };
}
