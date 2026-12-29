import type { FastifyInstance } from "fastify";
import { requireManager } from "../auth.ts";
import { HttpError } from "../errors.ts";
import { parseAsOf, parseHealthView, parsePositiveInteger } from "./query-parsers.ts";
import { getManagerWorklist } from "../services/worklist.service.ts";

type WorklistQuery = {
  asOf?: unknown;
  page?: unknown;
  pageSize?: unknown;
  status?: unknown;
  q?: unknown;
  view?: unknown;
};

export async function registerWorklistRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: WorklistQuery }>(
    "/api/managers/me/worklist",
    async (request, reply) => {
      const manager = requireManager(request);
      const asOf = parseAsOf(request.query.asOf);
      const page = parsePositiveInteger(request.query.page, 1, Number.MAX_SAFE_INTEGER);
      const pageSize = parsePositiveInteger(request.query.pageSize, 20, 100);
      const { status, q = "" } = request.query;
      const view = parseHealthView(request.query.view);

      if (
        status !== undefined &&
        status !== "at_risk" &&
        status !== "watch" &&
        status !== "healthy"
      ) {
        throw new HttpError(400, "bad_filter");
      }
      if (typeof q !== "string") throw new HttpError(400, "bad_filter");

      const result = getManagerWorklist(app.db, manager, asOf, {
        status,
        search: q.trim().toLowerCase(),
        page,
        pageSize,
        view,
      });

      reply.header("x-status-counts", JSON.stringify(result.statusCounts));
      return result.worklist;
    },
  );
}
