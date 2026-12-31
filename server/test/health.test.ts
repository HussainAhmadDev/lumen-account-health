import { addDays } from "../src/health/calc.ts";
import { today } from "../src/dates.ts";
import { commonClosures } from "../src/health/calc.ts";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { FastifyInstance } from "fastify";
import type { Account, Health, Worklist } from "../../shared/src/types.ts";
import { buildApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { isAtOrBeforeMorningCutoff, localDate, localTime, round } from "../src/health/calc.ts";
import { byPriority, computeHealth, currentProduct } from "../src/health/signals.ts";
import type { Line, ProductInfo, SalonData } from "../src/health/signals.ts";
import { loadSeed } from "../src/seed.ts";
import { loadAccountHealthData, productMap } from "../src/repositories/health.repository.ts";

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

  test("a new salon has no cadence or revenue level and adds no reason for them", () => {
    const health = computeHealth(
      salon({ openedOn: "2026-11-01", lines: [sale("2026-11-02")] }), products, "2026-11-30", ids);
    assert.equal(health.signals.cadence.level, null);
    assert.equal(health.signals.revenue.level, null);
    assert.deepEqual(health.reasons, []);
  });

  test("coverage uses the owner's 60% and 80% boundaries", () => {
    const coverageProducts = new Map<number, ProductInfo>(
      [10, 11, 12, 13, 14].map((id) => [id, { stocked: true, replacedBy: null }]),
    );
    const productIds = [10, 11, 12, 13, 14];
    const levelAt = (coveredCount: number) => computeHealth(
      salon({
        treatments: [{ addedOn: "2025-01-01", removedOn: null, productIds }],
        lines: productIds.slice(0, coveredCount).map((productId) =>
          sale("2026-11-01", productId)),
      }),
      coverageProducts,
      "2026-11-30",
      ids,
    ).signals.coverage.level;

    assert.equal(levelAt(4), "ok"); // 80%
    assert.equal(levelAt(3), "watch"); // exactly 60%
    assert.equal(levelAt(2), "risk"); // below 60%
  });

  test("cadence uses the owner's 1.5x and 2.5x boundaries", () => {
    const lines = ["2026-10-01", "2026-10-11", "2026-10-21"].map((date) => sale(date));
    const levelAt = (asOf: string) =>
      computeHealth(salon({ lines }), products, asOf, ids).signals.cadence.level;

    assert.equal(levelAt("2026-11-05"), "ok"); // exactly 1.5x
    assert.equal(levelAt("2026-11-06"), "watch"); // above 1.5x
    assert.equal(levelAt("2026-11-15"), "watch"); // exactly 2.5x
    assert.equal(levelAt("2026-11-16"), "risk"); // above 2.5x
  });

  test("revenue uses the exact 10% and 30% decline boundaries", () => {
    const at = (current: number, previous: number) =>
      computeHealth(salon({ lines: [
        sale("2026-08-01", 2, 1, previous),
        sale("2026-11-01", 2, 1, current),
      ] }), products, "2026-11-30", ids).signals.revenue.level;

    assert.equal(at(90_000, 100_000), "ok"); // exactly 10% decline
    assert.equal(at(89_000, 100_000), "watch"); // above 10%
    assert.equal(at(70_000, 100_000), "watch"); // exactly 30% decline
    assert.equal(at(69_000, 100_000), "risk"); // above 30%
  });

  test("tier thresholds remain £6,000 for Silver and £12,000 for Gold", () => {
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

  test("dropped products use the owner's 1-2 Watch and 3+ Risk boundaries", () => {
    const productMap = new Map<number, ProductInfo>(
      [2, 4, 5].map((id) => [id, { stocked: true, replacedBy: null }]),
    );
    const healthFor = (productIds: number[]) => computeHealth(
      salon({
        treatments: [],
        lines: productIds.map((productId) => sale("2026-08-01", productId)),
      }),
      productMap,
      "2026-11-30",
      ids,
    ).signals.dropped;

    assert.equal(healthFor([]).level, "ok");
    assert.deepEqual(healthFor([2]).products, [2]);
    assert.equal(healthFor([2]).level, "watch");
    assert.equal(healthFor([2, 4]).level, "watch");
    assert.equal(healthFor([2, 4, 5]).level, "risk");
  });

  test("dates follow the salon's clock and rounding goes away from zero", () => {
    assert.equal(localDate("2026-06-27T00:10:00Z", "America/New_York"), "2026-06-26");
    assert.equal(localDate("2026-06-27T23:30:00Z", "Europe/London"), "2026-06-28");
    assert.equal(round(-0.125, 2), -0.13);
    assert.equal(round(1.005, 2), 1.01);
  });

  test("the morning view includes orders through 06:00 in each salon's timezone", () => {
    const asOf = "2026-11-30";
    assert.equal(localTime("2026-11-30T06:00:00Z", "Europe/London"), "06:00:00.000");
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T06:00:00Z", "Europe/London", asOf), true);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T06:00:00.001Z", "Europe/London", asOf), false);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T06:01:00Z", "Europe/London", asOf), false);
    // The same UTC instant is still before 06:00 in New York.
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T10:59:00Z", "America/New_York", asOf), true);
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-30T11:01:00Z", "America/New_York", asOf), false);
    // Previous local days are included regardless of their time.
    assert.equal(isAtOrBeforeMorningCutoff("2026-11-29T23:59:00Z", "Europe/London", asOf), true);
  });
});


describe("chain tier eligibility", () => {
  let db: ReturnType<typeof openDb>;

  before(() => {
    db = openDb(":memory:");
    loadSeed(db);
    db.prepare("UPDATE salon SET opened_on = ? WHERE id = ?").run("2026-05-01", 6);
    db.prepare("UPDATE salon SET opened_on = ? WHERE id = ?").run("2025-01-01", 18);
  });

  after(() => db.close());

  test("uses the head-office opening date even when a branch opened earlier", () => {
    const branch: Account = {
      id: 18,
      name: "Harlow & Finch Camden",
      city: "London",
      timezone: "Europe/London",
      parentId: 6,
      openedOn: "2025-01-01",
    };
    const loaded = loadAccountHealthData(db, [branch], "2026-11-30").get(branch.id);
    assert.ok(loaded);
    assert.equal(loaded.data.openedOn, "2026-05-01");

    const health = computeHealth(
      loaded.data,
      productMap(db),
      "2026-11-30",
      { accountId: branch.id, chainId: 6 },
    );
    assert.equal(health.signals.tier.previous, health.signals.tier.current);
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

  test("chain detail lists the head office and its branches", async () => {
    const response = await get("/api/accounts/18/chain?asOf=2026-11-30", lead);
    assert.equal(response.statusCode, 200);
    const members = response.json() as Account[];
    assert.ok(members.length >= 2);
    assert.equal(members[0]?.id, 6);
    assert.ok(members.some((member) => member.id === 18));
    assert.ok(members.every((member) => (member.parentId ?? member.id) === 6));
    assert.equal((await get("/api/accounts/18/chain?asOf=2026-11-30", "mr-9b3c5e61")).statusCode, 404);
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


describe("morning cutoff", () => {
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
      "INSERT INTO order_line (order_id, product_id, qty, unit_price_pence) VALUES (?, 1, 1, 100)",
    );
    insertOrder.run(firstId, "2099-01-01T06:00:00.000Z");
    insertLine.run(firstId);
    insertOrder.run(firstId + 1, "2099-01-01T06:01:00.000Z");
    insertLine.run(firstId + 1);
    app = buildApp(db);
    await app.ready();
  });

  after(async () => {
    await app.close();
    db.close();
  });

  test("health includes an order at 06:00 local time but excludes one at 06:01", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/accounts/1/health?asOf=2099-01-01",
      headers: { "x-manager-token": "gw-7c1e9b35" },
    });
    assert.equal(response.statusCode, 200);
    const morningHealth = response.json() as Health;
    assert.equal(morningHealth.signals.revenue.currentPence, 100);

    const liveResponse = await app.inject({
      method: "GET",
      url: "/api/accounts/1/health?asOf=2099-01-01&view=live",
      headers: { "x-manager-token": "gw-7c1e9b35" },
    });
    assert.equal(liveResponse.statusCode, 200);
    const liveHealth = liveResponse.json() as Health;
    assert.equal(liveHealth.signals.revenue.currentPence, 200);

    const morningWorklistResponse = await app.inject({
      method: "GET",
      url: "/api/managers/me/worklist?asOf=2099-01-01&pageSize=100&view=morning",
      headers: { "x-manager-token": "gw-7c1e9b35" },
    });
    assert.equal(morningWorklistResponse.statusCode, 200);
    const morningWorklist = morningWorklistResponse.json() as Worklist;
    assert.equal(
      morningWorklist.items.find((item) => item.accountId === 1)?.signals.revenue.currentPence,
      100,
    );

    const liveWorklistResponse = await app.inject({
      method: "GET",
      url: "/api/managers/me/worklist?asOf=2099-01-01&pageSize=100&view=live",
      headers: { "x-manager-token": "gw-7c1e9b35" },
    });
    assert.equal(liveWorklistResponse.statusCode, 200);
    const liveWorklist = liveWorklistResponse.json() as Worklist;
    assert.equal(
      liveWorklist.items.find((item) => item.accountId === 1)?.signals.revenue.currentPence,
      200,
    );

    const invalidView = await app.inject({
      method: "GET",
      url: "/api/accounts/1/health?asOf=2099-01-01&view=tomorrow",
      headers: { "x-manager-token": "gw-7c1e9b35" },
    });
    assert.equal(invalidView.statusCode, 400);
    assert.deepEqual(invalidView.json(), { error: "bad_view" });
  });
});
