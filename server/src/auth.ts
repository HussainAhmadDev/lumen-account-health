import type { FastifyRequest } from "fastify";
import { unauthorized } from "./errors.ts";
import { findManagerByToken } from "./repositories/manager.repository.ts";
import type { ManagerInfo } from "../../shared/src/types.ts";

/** Returns the manager identified by x-manager-token, or throws a 401 error. */
export function requireManager(request: FastifyRequest): ManagerInfo {
  const token = request.headers["x-manager-token"];
  if (typeof token !== "string" || token.length === 0) {
    throw unauthorized();
  }

  const manager = findManagerByToken(request.server.db, token);
  if (!manager) {
    throw unauthorized();
  }

  return manager;
}
