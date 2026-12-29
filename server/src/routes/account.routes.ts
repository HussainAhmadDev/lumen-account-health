import type { FastifyInstance, FastifyRequest } from "fastify";
import { requireManager } from "../auth.ts";
import { today } from "../dates.ts";
import { HttpError } from "../errors.ts";
import { parseAsOf, parseHealthView } from "./query-parsers.ts";
import {
  getAccountMenu,
  getAccountOrders,
  getManagerAccount,
  getManagerAccounts,
  getManagerChainMembers,
  getProducts,
} from "../services/account.service.ts";
import { getAccountHealth } from "../services/health.service.ts";

type AccountParams = {
  Params: { id: string };
};

type AccountQuery = AccountParams & {
  Querystring: { asOf?: unknown };
};

function parseAccountId(value: string): number {
  if (!/^\d+$/.test(value)) return Number.NaN;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : Number.NaN;
}

function getAccountContext(
  app: FastifyInstance,
  request: FastifyRequest<AccountQuery>,
) {
  const manager = requireManager(request);
  const asOf = request.query.asOf === undefined
    ? undefined
    : parseAsOf(request.query.asOf);
  const account = getManagerAccount(
    app.db,
    manager,
    parseAccountId(request.params.id),
    asOf ?? today(),
  );

  return { account, asOf };
}

export async function registerAccountRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { asOf?: unknown; ids?: unknown } }>(
    "/api/accounts",
    async (request) => {
      const manager = requireManager(request);
      const accounts = getManagerAccounts(app.db, manager, parseAsOf(request.query.asOf));
      const { ids } = request.query;

      if (ids === undefined) return accounts;
      if (typeof ids !== "string" || !/^\d+(,\d+){0,99}$/.test(ids)) {
        throw new HttpError(400, "bad_filter");
      }

      const requestedIds = new Set(ids.split(",").map(Number));
      return accounts.filter((account) => requestedIds.has(account.id));
    },
  );

  app.get<AccountQuery>("/api/accounts/:id", async (request) =>
    getAccountContext(app, request).account,
  );

  app.get<AccountQuery>("/api/accounts/:id/chain", async (request) => {
    const manager = requireManager(request);
    const { account, asOf } = getAccountContext(app, request);
    return getManagerChainMembers(app.db, manager, account, asOf ?? today());
  });

  app.get<AccountQuery>("/api/accounts/:id/orders", async (request) => {
    const { account, asOf } = getAccountContext(app, request);
    return getAccountOrders(app.db, account, asOf);
  });

  app.get<AccountQuery>("/api/accounts/:id/menu", async (request) => {
    const { account, asOf } = getAccountContext(app, request);
    return getAccountMenu(app.db, account.id, asOf);
  });

  app.get("/api/products", async (request) => {
    requireManager(request);
    return getProducts(app.db);
  });

  app.get<{ Params: { id: string }; Querystring: { asOf?: unknown; view?: unknown } }>("/api/accounts/:id/health", async (request) => {
    const manager = requireManager(request);
    const asOf = parseAsOf(request.query.asOf);
    const view = parseHealthView(request.query.view);
    const account = getManagerAccount(
      app.db,
      manager,
      parseAccountId(request.params.id),
      asOf,
    );

    return getAccountHealth(app.db, account, asOf, view);
  });
}
