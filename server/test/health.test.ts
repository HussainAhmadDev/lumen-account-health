import { addDays } from "../src/health/calc.ts";
import { today } from "../src/dates.ts";
import { commonClosures } from "../src/health/calc.ts";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { FastifyInstance } from "fastify";
import type { Health, Worklist } from "../../shared/src/types.ts";
import { buildApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { isAtOrBeforeMorningCutoff, isIncludedInHealthView, localDate, localTime, round } from "../src/health/calc.ts";
import { byPriority, computeHealth, currentProduct } from "../src/health/signals.ts";
import type { Line, ProductInfo, SalonData } from "../src/health/signals.ts";
import { loadSeed } from "../src/seed.ts";

const products = new Map<number, ProductInfo>([
  [1, { stocked: false, replacedBy: 2 }],
  [2, { stocked: true, replacedBy: null }],
  [3, { stocked: false, replacedBy: null }],
]);
const ids = { accountId: 1, chainId: null };
const sale = (date: string, productId = 2, qty = 1, pence = 1000): Line => ({ date, kind: "sale", productId, qty, pence });
const salon = (over: Partial<SalonData>): SalonData => ({
  openedOn: "2025-01-01",
  lines: [],
  treatments: [{ addedOn: "2025-01-01", removedOn: null, productIds: [1, 3] }],
  closures: [],
  ...over,
});

describe("rules", () => {
  test("a replaced product counts as its successor; an unsellable one is ignored", () => {
    assert.equal(currentProduct(1, products), 2);
    assert.equal(currentProduct(3, products), null);
    const health = computeHealth(salon({ lines: [sale("2026-11-01")] }), products, "2026-11-30", ids);
    assert.deepEqual(health.signals.coverage, { level: "ok", ratio: 1, covered: [2], missing: [] });
  });

  test("a fully returned product is not covered", () => {
    const lines: Line[] = [sale("2026-11-01"), { date: "2026-11-02", kind: "return", productId: 2, qty: -1, pence: -1000 }];
    const health = computeHealth(salon({ lines }), products, "2026-11-30", ids);
    assert.deepEqual(health.signals.coverage.missing, [2]);
  });

  test("closed days do not make a salon late", () => {
    const lines = ["2026-06-01", "2026-06-15", "2026-06-29", "2026-07-13"].map((d) => sale(d));
    const open = computeHealth(salon({ lines }), products, "2026-09-01", ids);
    const closed = computeHealth(
      salon({ lines, closures: [{ from: "2026-08-01", to: "2026-08-31" }] }), products, "2026-09-01", ids);
    assert.equal(open.signals.cadence.level, "risk");
    assert.equal(closed.signals.cadence.level, "ok");
  });

  test("a closure does not erase lateness accrued before the closure began", () => {
    const lines = [sale("2026-06-01"), sale("2026-06-11"), sale("2026-06-21")];
    const health = computeHealth(
      salon({ lines, closures: [{ from: "2026-07-10", to: "2026-07-20" }] }),
      products,
      "2026-07-15",
      ids,
    );
    // 19 open days elapsed from June 21 to July 15, minus six closed days
    // before the 15th, gives 18/10 = 1.8 (Watch).
    assert.equal(health.signals.cadence.level, "watch");
  });

  test("a new salon has no cadence or revenue level and adds no reason for them", () => {
    const health = computeHealth(
      salon({ openedOn: "2026-11-01", lines: [sale("2026-11-02")] }), products, "2026-11-30", ids);
    assert.equal(health.signals.cadence.level, null);
    assert.equal(health.signals.revenue.level, null);
    assert.deepEqual(health.reasons, []);
  });

  test("revenue compares unrounded values at the confirmed boundaries", () => {
    const at = (current: number, previous = 100_000) =>
      computeHealth(
        salon({ lines: [sale("2026-08-01", 2, 1, previous), sale("2026-11-01", 2, 1, current)] }),
        products,
        "2026-11-30",
        ids,
      ).signals.revenue;

    assert.equal(at(90_000).level, "ok"); // exactly -10%
    assert.equal(at(89_999).level, "watch");
    assert.equal(at(89_999).change, -0.1); // Display rounds to -10%, classification remains Watch.
    assert.equal(at(70_000).level, "watch"); // exactly -30%
    assert.equal(at(70_000).change, -0.3);
    assert.equal(at(69_999).level, "risk");
    assert.equal(at(110_000).level, "ok");

    const tierAt = (current: number, previous: number) => computeHealth(
      salon({ lines: [
        sale("2026-05-01", 2, 1, previous),
        sale("2026-08-01", 2, 1, current),
      ] }), products, "2026-11-30", ids,
    ).signals.tier;
    assert.deepEqual(tierAt(1_200_000, 600_000), { level: "ok", current: "gold", previous: "silver" });
    assert.deepEqual(tierAt(600_000, 1_200_000), { level: "watch", current: "silver", previous: "gold" });
    assert.deepEqual(tierAt(599_999, 600_000), { level: "watch", current: "bronze", previous: "silver" });
  });

  test("coverage uses 80% and 60% boundaries without rounding first", () => {
    const coverageProducts = new Map<number, ProductInfo>(
      Array.from({ length: 200 }, (_, index) => [index + 1, { stocked: true, replacedBy: null }]),
    );
    const treatments = [{ addedOn: "2025-01-01", removedOn: null, productIds: Array.from({ length: 100 }, (_, i) => i + 1) }];
    const levelFor = (covered: number) => computeHealth(
      salon({
        treatments,
        lines: Array.from({ length: covered }, (_, index) => sale("2026-11-01", index + 1)),
      }),
      coverageProducts,
      "2026-11-30",
      ids,
    ).signals.coverage.level;

    assert.equal(levelFor(80), "ok");
    assert.equal(levelFor(79), "watch");
    assert.equal(levelFor(60), "watch");
    assert.equal(levelFor(59), "risk");

    const nearBoundary = computeHealth(
      salon({
        treatments: [{ addedOn: "2025-01-01", removedOn: null, productIds: Array.from({ length: 200 }, (_, i) => i + 1) }],
        lines: Array.from({ length: 159 }, (_, index) => sale("2026-11-01", index + 1)),
      }),
      coverageProducts,
      "2026-11-30",
      ids,
    ).signals.coverage;
    assert.equal(nearBoundary.ratio, 0.8); // 79.5% rounds to 0.80 for display.
    assert.equal(nearBoundary.level, "watch"); // Classification uses the unrounded 79.5%.
  });

  test("cadence uses strict 1.5 and 2.5 multipliers", () => {
    const lines = [sale("2026-01-01"), sale("2026-01-11"), sale("2026-01-21")];
    const levelAt = (asOf: string) => computeHealth(salon({ lines }), products, asOf, ids).signals.cadence.level;
    assert.equal(levelAt("2026-02-05"), "ok"); // 15 / 10 = 1.5
    assert.equal(levelAt("2026-02-06"), "watch");
    assert.equal(levelAt("2026-02-15"), "watch"); // 25 / 10 = 2.5
    assert.equal(levelAt("2026-02-16"), "risk");
  });

  test("one or two dropped products are Watch; three are Risk", () => {
    const sellableProducts = new Map<number, ProductInfo>(
      [10, 11, 12].map((id) => [id, { stocked: true, replacedBy: null }]),
    );
    const levelFor = (count: number) => computeHealth(
      salon({
        lines: [10, 11, 12].slice(0, count).map((id) => sale("2026-08-01", id)),
      }),
      sellableProducts,
      "2026-11-30",
      ids,
    ).signals.dropped.level;
    assert.equal(levelFor(0), "ok");
    assert.equal(levelFor(1), "watch");
    assert.equal(levelFor(2), "watch");
    assert.equal(levelFor(3), "risk");
  });

  test("returns reduce revenue and product quantities in the return period", () => {
    const lines: Line[] = [
      sale("2026-08-01", 2, 2, 20_000),
      { date: "2026-10-01", kind: "return", productId: 2, qty: 1, pence: 10_000 },
    ];
    const health = computeHealth(salon({ lines }), products, "2026-11-30", ids);
    assert.equal(health.signals.revenue.previousPence, 20_000);
    assert.equal(health.signals.revenue.currentPence, -10_000);
    assert.deepEqual(health.signals.dropped.products, [2]);
  });

  test("tier spend is net of returns in the quarter when the return is placed", () => {
    const lines: Line[] = [
      sale("2026-07-10", 2, 1, 1_200_000),
      { date: "2026-08-10", kind: "return", productId: 2, qty: 1, pence: 600_000 },
    ];
    const health = computeHealth(salon({ lines }), products, "2026-11-30", ids);
    assert.equal(health.signals.tier.current, "silver");
  });

  test("cadence uses the last six gaps and nulls every field with fewer than three order days", () => {
    const tooFew = computeHealth(salon({ lines: [sale("2026-11-01"), sale("2026-11-10")] }), products, "2026-11-30", ids);
    assert.deepEqual(tooFew.signals.cadence, { level: null, daysSinceLastOrder: null, usualGapDays: null });

    const dates = ["2026-08-01", "2026-08-10", "2026-08-20", "2026-09-01", "2026-09-10", "2026-09-20", "2026-10-01", "2026-10-10"];
    const health = computeHealth(salon({ lines: dates.map((date) => sale(date)) }), products, "2026-10-10", ids);
    assert.equal(health.signals.cadence.usualGapDays, 10);
  });

  test("multiple genuine orders on one day count as one cadence order day", () => {
    const lines = [
      sale("2026-10-01"),
      sale("2026-10-01"),
      sale("2026-10-10"),
      sale("2026-10-20"),
    ];
    const health = computeHealth(salon({ lines }), products, "2026-10-20", ids);
    // The distinct order days are Oct 1, 10, and 20: gaps are 9 and 10 days.
    // With two values, the median is their average.
    assert.equal(health.signals.cadence.usualGapDays, 9.5);
    // Both genuine same-day orders still contribute to financial totals.
    assert.equal(health.signals.revenue.currentPence, 4_000);
  });

  test("a single net purchase in the previous 90 days qualifies as dropped", () => {
    const lines = [sale("2026-08-01", 2)];
    const health = computeHealth(salon({ lines }), products, "2026-11-30", ids);
    assert.deepEqual(health.signals.dropped.products, [2]);
  });

  test("dates follow the salon's clock and rounding goes away from zero", () => {
    assert.equal(localDate("2026-06-27T00:10:00Z", "America/New_York"), "2026-06-26");
    assert.equal(localDate("2026-06-27T23:30:00Z", "Europe/London"), "2026-06-28");
    assert.equal(round(-0.125, 2), -0.13);
    assert.equal(round(1.005, 2), 1.01);
  });

  test("the morning view uses the placed time and a salon-local inclusive 06:00 cutoff", () => {
    const asOf = "2026-11-30";
    assert.equal(localTime("2026-11-30T06:00:00Z", "Europe/London"), "06:00:00");
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T05:55:00Z", "Europe/London", asOf), true);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T06:00:00Z", "Europe/London", asOf), true);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T06:00:00.500Z", "Europe/London", asOf), false);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T06:00:01Z", "Europe/London", asOf), false);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T06:01:00Z", "Europe/London", asOf), false);
    // The same UTC instant is still before 06:00 in New York.
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T10:59:00Z", "America/New_York", asOf), true);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T11:01:00Z", "America/New_York", asOf), false);
    // Previous local days are included regardless of their time.
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-29T23:59:00Z", "Europe/London", asOf), true);

    // A 05:55 placement is included even if it reaches Lumen later: placed_at is authoritative.
    assert.equal(isIncludedInHealthView(
      "2026-11-30T05:55:00Z", "Europe/London", asOf, "morning", new Date("2026-11-30T07:00:00Z"),
    ), true);
    // The same-day order is visible in live view by 09:05, but not in the morning snapshot.
    assert.equal(isIncludedInHealthView(
      "2026-11-30T09:00:00Z", "Europe/London", asOf, "live", new Date("2026-11-30T09:05:00Z"),
    ), true);
    assert.equal(isIncludedInHealthView(
      "2026-11-30T09:00:00Z", "Europe/London", asOf, "morning", new Date("2026-11-30T09:05:00Z"),
    ), false);
    assert.equal(isIncludedInHealthView(
      "2026-11-30T09:00:00Z", "Europe/London", asOf, "live", new Date("2026-11-30T08:59:59Z"),
    ), false);
    // Future-dated records are never included, even when asOf is a future date.
    assert.equal(isIncludedInHealthView(
      "2099-01-01T05:55:00Z", "Europe/London", "2099-01-02", "morning", new Date("2026-11-30T07:00:00Z"),
    ), false);
  });
});

describe("endpoints", () => {
  let app: FastifyInstance;
  const hannah = "hc-4f7a1d2e";
  const lead = "gw-7c1e9b35";
  const get = (url: string, token = hannah) => app.inject({ method: "GET", url, headers: { "x-manager-token": token } });

  before(async () => {
    const db = openDb(":memory:");
    loadSeed(db);
    app = buildApp(db);
    await app.ready();
  });
  after(async () => app.close());

  test("error codes", async () => {
    const cases: [string, string, number, string][] = [
      ["/api/accounts/1/health?asOf=2026-02-30", hannah, 400, "bad_date"],
      ["/api/accounts/1/health?asOf=", hannah, 400, "bad_date"],
      ["/api/accounts/1/health", "nope", 401, "unauthorized"],
      ["/api/accounts/999/health", lead, 404, "not_found"],
      ["/api/managers/me/worklist?page=0", hannah, 400, "bad_page"],
      ["/api/managers/me/worklist?pageSize=101", hannah, 400, "bad_page"],
      ["/api/managers/me/worklist?page=1.5", hannah, 400, "bad_page"],
      ["/api/managers/me/worklist?view=unknown", hannah, 400, "bad_view"],
      ["/api/accounts/1/health?view=unknown", hannah, 400, "bad_view"],
    ];
    for (const [url, token, status, error] of cases) {
      const response = await get(url, token);
      assert.equal(response.statusCode, status, url);
      assert.deepEqual(response.json(), { error }, url);
    }
  });

  test("the book is the one held on asOf", async () => {
    assert.equal((await get("/api/accounts/1/health?asOf=2026-03-31")).statusCode, 404);
    assert.equal((await get("/api/accounts/1/health?asOf=2026-04-01")).statusCode, 200);
  });

  test("the head-office manager owns branch access", async () => {
    const branch = (await get("/api/accounts/18/health?asOf=2026-11-30")).json() as Health;
    assert.equal(branch.accountId, 18);
    assert.equal(branch.chainId, 6);
    assert.equal((await get("/api/accounts/18/health?asOf=2026-11-30", "mr-9b3c5e61")).statusCode, 404);
  });

  test("a branch is judged with its chain, and the lead sees every account", async () => {
    const branch = (await get("/api/accounts/18/health?asOf=2026-11-30", lead)).json() as Health;
    const head = (await get("/api/accounts/6/health?asOf=2026-11-30", lead)).json() as Health;
    assert.equal(branch.chainId, 6);
    assert.deepEqual(branch.signals, head.signals);
    const list = (await get("/api/managers/me/worklist?asOf=2026-11-30&pageSize=100", lead)).json() as Worklist;
    assert.equal(list.total, 42);
    assert.equal(list.items.filter((item) => item.chainId === 6).length, 1);
  });

  test("worklist is worst first and a page past the end keeps the total", async () => {
    const list = (await get("/api/managers/me/worklist?asOf=2026-11-30&pageSize=100")).json() as Worklist;
    const rank = { at_risk: 0, watch: 1, healthy: 2 };
    const order = list.items.map((item) => rank[item.status]);
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    for (let index = 1; index < list.items.length; index += 1) {
      assert.ok(
        byPriority(list.items[index - 1]!, list.items[index]!) <= 0,
        `worklist order is wrong at index ${index}`,
      );
    }
    const past = (await get("/api/managers/me/worklist?asOf=2026-11-30&page=99")).json() as Worklist;
    assert.deepEqual(past.items, []);
    assert.equal(past.total, list.total);
  });
});

describe("records as of a past date", () => {
  let app: ReturnType<typeof buildApp>;
  const get = (url: string) => app.inject({ method: "GET", url, headers: { "x-manager-token": "mr-9b3c5e61" } });

  before(async () => {
    const db = openDb(":memory:");
    loadSeed(db);
    app = buildApp(db);
    await app.ready();
  });
  after(async () => app.close());

  // Marcus held salon 1 until 2026-03-31.
  test("a former holder reads the record up to that date and nothing newer", async () => {
    for (const path of ["", "/orders", "/menu"]) {
      assert.equal((await get(`/api/accounts/1${path}`)).statusCode, 404, path);
      assert.equal((await get(`/api/accounts/1${path}?asOf=2026-03-31`)).statusCode, 200, path);
    }
    const orders = (await get("/api/accounts/1/orders?asOf=2026-03-31")).json() as { placedAt: string }[];
    assert.ok(orders.length > 0);
    assert.ok(orders.every((o) => o.placedAt < "2026-04-02"));
    assert.equal((await get("/api/accounts/1/orders?asOf=2099-01-01")).statusCode, 404);
  });

  test("a chain is closed only when every member is", () => {
    assert.deepEqual(commonClosures([]), []);
    const august = [{ from: "2026-08-01", to: "2026-08-31" }];
    assert.deepEqual(commonClosures([august, []]), []);
    assert.deepEqual(commonClosures([august, [{ from: "2026-08-20", to: "2026-09-05" }]]), [
      { from: "2026-08-20", to: "2026-08-31" },
    ]);
  });
});

describe("assignments that start later, and worklist filters", () => {
  let app: ReturnType<typeof buildApp>;
  const hannah = "hc-4f7a1d2e";
  const lead = "gw-7c1e9b35";
  const get = (url: string, token = hannah) => app.inject({ method: "GET", url, headers: { "x-manager-token": token } });
  const ids = async (url: string, token = hannah) => {
    const body = (await get(url, token)).json();
    return (body.items ?? body).map((x: { id?: number; accountId?: number }) => x.accountId ?? x.id);
  };

  const tomorrow = addDays(today(), 1);
  const yesterday = addDays(today(), -1);

  before(async () => {
    const db = openDb(":memory:");
    loadSeed(db);
    // Hannah holds 900 from tomorrow, 901 from today and 902 until today. The seed file is untouched.
    const salon = db.prepare("INSERT INTO salon VALUES (?, ?, 'Leeds', 'Europe/London', NULL, '2025-12-01')");
    const assign = db.prepare(
      "INSERT INTO assignment (salon_id, manager_id, from_date, to_date) SELECT ?, id, ?, ? FROM manager WHERE token = ?",
    );
    salon.run(900, "Starts Tomorrow");
    salon.run(901, "Starts Today");
    salon.run(902, "Ends Today");
    assign.run(900, tomorrow, null, hannah);
    assign.run(901, today(), null, hannah);
    assign.run(902, "2025-12-01", today(), hannah);
    app = buildApp(db);
    await app.ready();
  });
  after(async () => app.close());

  test("every route follows the book held on the requested asOf, future dates included", async () => {
    const cases: [number, string | undefined, boolean][] = [
      [900, undefined, false],
      [900, today(), false],
      [900, tomorrow, true],
      [900, "2099-01-01", true],
      [901, yesterday, false],
      [901, today(), true],
      [902, today(), true],
      [902, tomorrow, false],
    ];
    for (const [id, asOf, held] of cases) {
      const query = asOf ? `?asOf=${asOf}` : "";
      for (const path of ["", "/health", "/orders", "/menu"]) {
        const url = `/api/accounts/${id}${path}${query}`;
        assert.equal((await get(url)).statusCode, held ? 200 : 404, url);
        assert.equal((await get(url, lead)).statusCode, 200, `lead ${url}`);
      }
      const and = asOf ? `&asOf=${asOf}` : "";
      for (const url of [`/api/managers/me/worklist?pageSize=100${and}`, `/api/accounts${query}`]) {
        assert.equal((await ids(url)).includes(id), held, `${id} ${url}`);
      }
    }
  });

  test("health is calculated for the requested date", async () => {
    const health = (await get("/api/accounts/900/health?asOf=2099-01-01")).json() as Health;
    assert.equal(health.asOf, "2099-01-01");
  });

  test("the lead keeps historical access", async () => {
    assert.equal((await get("/api/accounts/1/health?asOf=2026-03-31", lead)).statusCode, 200);
  });

  test("status and search filter the whole book before paging, and the body keeps its shape", async () => {
    const base = "/api/managers/me/worklist?asOf=2026-11-30";
    const all = await get(`${base}&pageSize=100`, lead);
    const counts = JSON.parse(String(all.headers["x-status-counts"]));
    assert.deepEqual(Object.keys(all.json()), ["asOf", "page", "pageSize", "total", "items"]);
    const atRisk = (await get(`${base}&status=at_risk&pageSize=1`, lead)).json() as Worklist;
    assert.equal(atRisk.total, counts.at_risk);
    assert.equal(atRisk.items.length, 1);
    assert.deepEqual(await ids(`${base}&q=HARLOW%20%26%20FINCH`, lead), [6]);
    assert.deepEqual(await ids("/api/accounts?ids=18,6", lead).then((found) => found.sort()), [18, 6]);
    for (const url of [`${base}&status=nope`, "/api/accounts?ids=1,x"]) {
      assert.equal((await get(url, lead)).statusCode, 400, url);
    }
  });
});


describe("morning and live health views", () => {
  let app: FastifyInstance;
  let db: ReturnType<typeof openDb>;

  before(async () => {
    db = openDb(":memory:");
    loadSeed(db);
    const firstId = Number(
      (db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM sales_order").get() as { id: number }).id,
    );
    const insertOrder = db.prepare(
      "INSERT INTO sales_order (id, salon_id, placed_at, kind) VALUES (?, 1, ?, 'sale')",
    );
    const insertLine = db.prepare(
      "INSERT INTO order_line (order_id, product_id, qty, unit_price_pence) VALUES (?, 2, 1, 100)",
    );
    // One placed before 06:00 (even if it reached Lumen later) and one after it.
    insertOrder.run(firstId, "2026-11-30T05:55:00.000Z");
    insertLine.run(firstId);
    insertOrder.run(firstId + 1, "2026-11-30T06:01:00.000Z");
    insertLine.run(firstId + 1);
    app = buildApp(db);
    await app.ready();
  });

  after(async () => {
    await app.close();
    db.close();
  });

  test("morning view applies cutoff; live view includes later orders", async () => {
    const headers = { "x-manager-token": "gw-7c1e9b35" };
    const morning = await app.inject({
      method: "GET",
      url: "/api/accounts/1/health?asOf=2026-11-30&view=morning",
      headers,
    });
    const live = await app.inject({
      method: "GET",
      url: "/api/accounts/1/health?asOf=2026-11-30&view=live",
      headers,
    });
    assert.equal(morning.statusCode, 200);
    assert.equal(live.statusCode, 200);
    const morningSpend = (morning.json() as Health).signals.revenue.currentPence;
    const liveSpend = (live.json() as Health).signals.revenue.currentPence;
    assert.equal(liveSpend - morningSpend, 100); // The 06:01 order appears only in Live.
  });

  test("two orders with an identical placed timestamp remain separate purchases", async () => {
    const headers = { "x-manager-token": "gw-7c1e9b35" };
    const timestamp = "2026-11-30T12:00:00.000Z";
    const before = await app.inject({
      method: "GET",
      url: "/api/accounts/1/health?asOf=2026-11-30&view=live",
      headers,
    });
    const previousPence = (before.json() as Health).signals.revenue.currentPence;
    const firstId = Number(
      (db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM sales_order").get() as { id: number }).id,
    );
    const addOrder = db.prepare(
      "INSERT INTO sales_order (id, salon_id, placed_at, kind) VALUES (?, 1, ?, 'sale')",
    );
    const addLine = db.prepare(
      "INSERT INTO order_line (order_id, product_id, qty, unit_price_pence) VALUES (?, 2, 1, 100)",
    );
    addOrder.run(firstId, timestamp);
    addLine.run(firstId);
    addOrder.run(firstId + 1, timestamp);
    addLine.run(firstId + 1);

    const after = await app.inject({
      method: "GET",
      url: "/api/accounts/1/health?asOf=2026-11-30&view=live",
      headers,
    });
    const addedOrders = await app.inject({
      method: "GET",
      url: "/api/accounts/1/orders?asOf=2026-11-30",
      headers,
    });

    assert.equal(after.statusCode, 200);
    assert.equal((after.json() as Health).signals.revenue.currentPence, previousPence + 200);
    const matchingOrders = (addedOrders.json() as { placedAt: string }[])
      .filter((order) => order.placedAt === timestamp);
    assert.equal(matchingOrders.length, 2);
  });

  test("live endpoint reads newly placed orders on the current local day", async () => {
    const now = new Date();
    const asOf = localDate(now.toISOString(), "Europe/London");
    const url = `/api/accounts/1/health?asOf=${asOf}&view=live`;
    const headers = { "x-manager-token": "gw-7c1e9b35" };
    const before = await app.inject({ method: "GET", url, headers });
    assert.equal(before.statusCode, 200);
    const previousPence = (before.json() as Health).signals.revenue.currentPence;

    const id = Number(
      (db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM sales_order").get() as { id: number }).id,
    );
    db.prepare("INSERT INTO sales_order (id, salon_id, placed_at, kind) VALUES (?, 1, ?, 'sale')")
      .run(id, new Date(Date.now() - 30_000).toISOString());
    db.prepare("INSERT INTO order_line (order_id, product_id, qty, unit_price_pence) VALUES (?, 2, 1, 300)")
      .run(id);

    const after = await app.inject({ method: "GET", url, headers });
    assert.equal(after.statusCode, 200);
    assert.equal((after.json() as Health).signals.revenue.currentPence, previousPence + 300);
  });
});

describe("chain opening, local quarters and latest corrections", () => {
  let app: FastifyInstance;
  let db: ReturnType<typeof openDb>;

  before(async () => {
    db = openDb(":memory:");
    loadSeed(db);

    const insertSalon = db.prepare(
      "INSERT INTO salon (id, name, city, timezone, parent_id, opened_on) VALUES (?, ?, ?, ?, ?, ?)",
    );
    // The branch predates the head office, but tier eligibility belongs to the head office.
    insertSalon.run(900, "Example Chain Head", "London", "Europe/London", null, "2026-05-01");
    insertSalon.run(901, "Example Chain Branch", "London", "Europe/London", 900, "2025-12-01");
    insertSalon.run(902, "Pacific Salon", "Los Angeles", "America/Los_Angeles", null, "2025-01-01");
    insertSalon.run(903, "Corrected Salon", "Leeds", "Europe/London", null, "2025-01-01");

    const orderId = Number(
      (db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM sales_order").get() as { id: number }).id,
    );
    const addOrder = db.prepare(
      "INSERT INTO sales_order (id, salon_id, placed_at, kind) VALUES (?, ?, ?, 'sale')",
    );
    const addLine = db.prepare(
      "INSERT INTO order_line (order_id, product_id, qty, unit_price_pence) VALUES (?, 2, 1, ?)",
    );

    // Q2 spend would imply Gold, but the head office opened after Q2 began.
    addOrder.run(orderId, 901, "2026-05-15T12:00:00Z");
    addLine.run(orderId, 1_200_000);

    // 06:30 UTC on 1 April is still 31 March in Los Angeles (Q1 local time).
    addOrder.run(orderId + 1, 902, "2026-04-01T06:30:00Z");
    addLine.run(orderId + 1, 1_200_000);

    // This March order is corrected in place later; historical health must use latest data.
    addOrder.run(orderId + 2, 903, "2026-03-15T12:00:00Z");
    addLine.run(orderId + 2, 100);

    app = buildApp(db);
    await app.ready();
  });

  after(async () => {
    await app.close();
    db.close();
  });

  const getHealth = async (accountId: number, asOf: string) => app.inject({
    method: "GET",
    url: `/api/accounts/${accountId}/health?asOf=${asOf}`,
    headers: { "x-manager-token": "gw-7c1e9b35" },
  });

  test("chain tier eligibility uses the head-office opening date", async () => {
    const response = await getHealth(901, "2026-11-30");
    assert.equal(response.statusCode, 200);
    const health = response.json() as Health;
    assert.equal(health.chainId, 900);
    assert.deepEqual(health.signals.tier, { level: "ok", current: "bronze", previous: "bronze" });
  });

  test("quarter placement uses each salon's local calendar date", async () => {
    const response = await getHealth(902, "2026-07-01");
    assert.equal(response.statusCode, 200);
    const health = response.json() as Health;
    assert.deepEqual(health.signals.tier, { level: "watch", current: "bronze", previous: "gold" });
  });

  test("historical health reflects the latest correction to an earlier order", async () => {
    const before = await getHealth(903, "2026-03-31");
    assert.equal(before.statusCode, 200);
    const beforePence = (before.json() as Health).signals.revenue.currentPence;

    db.prepare(
      `UPDATE order_line
          SET unit_price_pence = 250
        WHERE order_id = (SELECT MAX(id) FROM sales_order WHERE salon_id = 903)`,
    ).run();

    const after = await getHealth(903, "2026-03-31");
    assert.equal(after.statusCode, 200);
    assert.equal((after.json() as Health).signals.revenue.currentPence, beforePence + 150);
  });
});
