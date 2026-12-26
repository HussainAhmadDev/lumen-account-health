import Fastify from "fastify";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { findAccount, listAccounts, listMenu, listOrders, listProducts } from "./accounts.ts";
import { requireManager } from "./auth.ts";
import type { Manager } from "./auth.ts";
import { today } from "./dates.ts";
import { HttpError, notFound } from "./errors.ts";
import { isCalendarDate, localDate } from "./health/calc.ts";
import { accountHealth, productMap } from "./health/load.ts";
import { byPriority } from "./health/signals.ts";
import type { Account, Worklist } from "../../shared/src/types.ts";

declare module "fastify" {
  interface FastifyInstance {
    db: DatabaseSync;
  }
}

type IdParams = { Params: { id: string } };
type RecordRoute = IdParams & { Querystring: { asOf?: unknown } };

export function buildApp(db: DatabaseSync): FastifyInstance {
  const app = Fastify({ logger: process.env.LOG_LEVEL ? { level: process.env.LOG_LEVEL } : false });
  app.decorate("db", db);

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.code });
    }
    app.log.error(error);
    return reply.code(500).send({ error: "internal_error" });
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "not_found" }));

  /** The account, when the caller holds it on `asOf`. Otherwise 404. */
  function accountFor(manager: Manager, rawId: string, asOf: string): Account {
    const id = /^\d+$/.test(rawId) ? Number(rawId) : NaN;
    const account = findAccount(db, manager, id, asOf);
    if (!account) {
      throw notFound();
    }
    return account;
  }

  /** For the record routes, where no `asOf` means the whole record as it is today. */
  function requireRecord(req: FastifyRequest<RecordRoute>): { account: Account; asOf: string | undefined } {
    const manager = requireManager(req);
    const asOf = req.query.asOf === undefined ? undefined : parseAsOf(req.query.asOf);
    return { account: accountFor(manager, req.params.id, asOf ?? today()), asOf };
  }

  app.get("/api/managers/me", async (req) => requireManager(req));

  // `ids` (optional) narrows the list, so a page of the worklist can fetch just its own names.
  app.get<{ Querystring: { asOf?: unknown; ids?: unknown } }>("/api/accounts", async (req) => {
    const manager = requireManager(req);
    const book = listAccounts(db, manager, parseAsOf(req.query.asOf));
    const { ids } = req.query;
    if (ids === undefined) return book;
    if (typeof ids !== "string" || !/^\d+(,\d+){0,99}$/.test(ids)) throw new HttpError(400, "bad_filter");
    const wanted = new Set(ids.split(",").map(Number));
    return book.filter((account) => wanted.has(account.id));
  });

  app.get<RecordRoute>("/api/accounts/:id", async (req) => requireRecord(req).account);

  // With `asOf`, orders and menu stop at that date, so a former holder sees nothing newer.
  app.get<RecordRoute>("/api/accounts/:id/orders", async (req) => {
    const { account, asOf } = requireRecord(req);
    const orders = listOrders(db, account.id);
    return asOf === undefined ? orders : orders.filter((o) => localDate(o.placedAt, account.timezone) <= asOf);
  });

  app.get<RecordRoute>("/api/accounts/:id/menu", async (req) => {
    const { account, asOf } = requireRecord(req);
    const menu = listMenu(db, account.id);
    if (asOf === undefined) return menu;
    return menu
      .filter((t) => t.addedOn <= asOf)
      .map((t) => (t.removedOn !== null && t.removedOn > asOf ? { ...t, removedOn: null } : t));
  });

  app.get("/api/products", async (req) => {
    requireManager(req);
    return listProducts(db);
  });

  app.get<RecordRoute>("/api/accounts/:id/health", async (req) => {
    const manager = requireManager(req);
    const asOf = parseAsOf(req.query.asOf);
    return accountHealth(db, accountFor(manager, req.params.id, asOf), asOf);
  });

  // `status` and `q` are optional additions that filter the whole book before paging. The body keeps
  // the pinned shape; counts per status for the unfiltered book travel in a header.
  app.get<{ Querystring: { asOf?: unknown; page?: unknown; pageSize?: unknown; status?: unknown; q?: unknown } }>(
    "/api/managers/me/worklist",
    async (req, reply): Promise<Worklist> => {
      const manager = requireManager(req);
      const asOf = parseAsOf(req.query.asOf);
      const page = parseCount(req.query.page, 1, Number.MAX_SAFE_INTEGER);
      const pageSize = parseCount(req.query.pageSize, 20, 100);
      const { status, q = "" } = req.query;
      if (status !== undefined && status !== "at_risk" && status !== "watch" && status !== "healthy") {
        throw new HttpError(400, "bad_filter");
      }
      if (typeof q !== "string") throw new HttpError(400, "bad_filter");
      const search = q.trim().toLowerCase();

      const book = listAccounts(db, manager, asOf).filter((account) => account.openedOn <= asOf);
      const products = productMap(db);
      const ranked = book
        .map((account) => ({ account, health: accountHealth(db, account, asOf, products) }))
        .sort((a, b) => byPriority(a.health, b.health));

      const counts = { all: ranked.length, at_risk: 0, watch: 0, healthy: 0 };
      for (const { health } of ranked) counts[health.status]++;
      reply.header("x-status-counts", JSON.stringify(counts));

      const items = ranked
        .filter(({ health }) => status === undefined || health.status === status)
        .filter(({ account }) => `${account.name} ${account.city}`.toLowerCase().includes(search))
        .map(({ health }) => health);
      const start = (page - 1) * pageSize;
      return { asOf, page, pageSize, total: items.length, items: items.slice(start, start + pageSize) };
    },
  );

  return app;
}

/** `asOf` from the query string; today in London when absent. */
function parseAsOf(value: unknown): string {
  if (value === undefined) return today();
  if (!isCalendarDate(value)) throw new HttpError(400, "bad_date");
  return value;
}

function parseCount(value: unknown, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(number >= 1 && number <= max)) throw new HttpError(400, "bad_page");
  return number;
}
