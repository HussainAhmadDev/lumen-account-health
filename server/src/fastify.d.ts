import type { DatabaseSync } from "node:sqlite";

// The database connection is attached once in buildApp and shared by route handlers.
declare module "fastify" {
  interface FastifyInstance {
    db: DatabaseSync;
  }
}
