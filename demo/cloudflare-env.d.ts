// Import binding types without replacing browser Request/Response declarations.
type D1Database = import("@cloudflare/workers-types").D1Database;
type D1PreparedStatement = import("@cloudflare/workers-types").D1PreparedStatement;
type D1Result<T = unknown> = import("@cloudflare/workers-types").D1Result<T>;
type R2Bucket = import("@cloudflare/workers-types").R2Bucket;
type R2ObjectBody = import("@cloudflare/workers-types").R2ObjectBody;
type R2Object = import("@cloudflare/workers-types").R2Object;
type ExecutionContext<Props = unknown> = import("@cloudflare/workers-types").ExecutionContext<Props>;

declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    SESSION_SECRET?: string;
    KAKAO_WEBHOOK_TOKEN?: string;
    TRAVEL?: { lookup(input: unknown): Promise<{ status: number; value: unknown }> };
  }
}
declare module "cloudflare:workers" {
  export const env: Cloudflare.Env;
}
