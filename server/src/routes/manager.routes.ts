import type { FastifyInstance } from "fastify";
import { requireManager } from "../auth.ts";

export async function registerManagerRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/managers/me", async (request) => requireManager(request));
}
