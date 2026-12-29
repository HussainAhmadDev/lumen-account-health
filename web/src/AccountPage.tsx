import { useState } from "react";
import type { HealthView, MenuTreatment, Order, Product } from "../../shared/src/types.ts";
import { api } from "./api.ts";
import { formatPence, formatPlacedAt } from "./format.ts";
import { ChainMembers } from "./ChainMembers.tsx";
import { HealthPanel } from "./HealthPanel.tsx";
import { HealthViewToolbar } from "./HealthViewToolbar.tsx";
import { capitalise, Failed, Loading, Notice } from "./ui.tsx";
import { useLoad } from "./useLoad.ts";

type Props = {
  token: string;
  accountId: number;
  asOf: string;
  view: HealthView;
  onViewChange: (view: HealthView) => void;
  onBack: () => void;
  onOpenAccount: (accountId: number) => void;
};

function orderTotal(order: Order): number {
  return order.lines.reduce((sum, line) => sum + line.qty * line.unitPricePence, 0);
}

const PAGE_SIZE = 10;

const day = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const formatDay = (date: string) => day.format(new Date(`${date}T00:00:00Z`));

export function AccountPage({ token, accountId, asOf, view, onViewChange, onBack, onOpenAccount }: Props) {
  // Each part loads and fails on its own, so one bad request never blanks the page.
  const account = useLoad(() => api.account(token, accountId, asOf), [token, accountId, asOf]);
  const health = useLoad(() => api.health(token, accountId, asOf, view), [token, accountId, asOf, view], 4 * 60 * 1000);
  const chainId = health.state === "ready" ? health.data.chainId : null;
  const chainMembers = useLoad(
    () => chainId === null ? Promise.resolve([]) : api.chain(token, accountId, asOf),
    [token, accountId, asOf, chainId],
  );
  const orders = useLoad(() => api.orders(token, accountId, asOf), [token, accountId, asOf]);
  const menu = useLoad(() => api.menu(token, accountId, asOf), [token, accountId, asOf]);
  const products = useLoad(() => api.products(token), [token]);

  const back = (
    <button className="ghost" onClick={onBack}>
      &larr; Worklist
    </button>
  );
  if (account.state === "error" && account.message.startsWith("404")) {
    return (
      <section>
        {back}
        <Notice title={asOf ? `This salon was not in your book on ${formatDay(asOf)}` : "This salon is not in your book"}>
          <span>Go back to the worklist to pick another salon.</span>
        </Notice>
      </section>
    );
  }

  const info = account.state === "ready" ? account.data : null;
  const isBranch = info !== null && info.parentId !== null;
  const isHead = info !== null && !isBranch && health.state === "ready" && health.data.chainId !== null;
  const names = new Map<number, string>(
    products.state === "ready" ? products.data.map((p: Product) => [p.id, p.name]) : [],
  );
  const productName = (id: number) =>
    names.get(id) ?? (products.state === "loading" ? "Loading name…" : `Product ${id}`);
  const scoped = (what: string) =>
    isBranch ? `This branch's ${what}` : isHead ? `Head office ${what}` : capitalise(what);

  return (
    <section>
      {back}
      <div className="summary">
        {account.state === "loading" && <Loading what="account" />}
        {account.state === "error" && (
          <>
            <h1>Salon {accountId}</h1>
            <Failed what="account details" message={account.message} retry={account.retry} />
          </>
        )}
        {info && (
          <>
            <h1>{info.name}</h1>
            <p className="meta">
              <span>{info.city}</span>
              <span>Opened {formatDay(info.openedOn)}</span>
              <span>{info.timezone} time</span>
              {(isBranch || isHead) && <span className="tag">{isBranch ? "Chain branch" : "Chain head office"}</span>}
            </p>
          </>
        )}
        {asOf && <p className="muted">Showing data as of {formatDay(asOf)}</p>}
      </div>

      <HealthViewToolbar
        view={view}
        onChange={onViewChange}
        updatedAt={health.state === "ready" ? health.updatedAt : undefined}
        refreshing={health.state === "ready" && Boolean(health.refreshing)}
        onRefresh={health.retry}
      />

      {products.state === "error" && <Failed what="product names" message={products.message} retry={products.retry} />}

      {health.state === "loading" && <Loading what="health" rows={4} />}
      {health.state === "error" && <Failed what="health" message={health.message} retry={health.retry} />}
      {health.state === "ready" && (
        <>
          <HealthPanel health={health.data} isBranch={isBranch} productName={productName} />
          {health.data.chainId !== null && chainMembers.state === "loading" && (
            <Loading what="chain locations" rows={2} />
          )}
          {health.data.chainId !== null && chainMembers.state === "ready" && (
            <ChainMembers
              accounts={chainMembers.data}
              currentAccountId={accountId}
              headOfficeId={health.data.chainId}
              onOpen={onOpenAccount}
            />
          )}
          {chainMembers.state === "error" && (
            <Failed what="chain locations" message={chainMembers.message} retry={chainMembers.retry} />
          )}
        </>
      )}

      <h2>{scoped("order history")}</h2>
      {orders.state === "error" ? (
        <Failed what="order history" message={orders.message} retry={orders.retry} />
      ) : orders.state === "loading" || account.state === "loading" ? (
        <Loading what="order history" rows={3} />
      ) : (
        <Orders orders={orders.data} timezone={info?.timezone ?? "UTC"} isBranch={isBranch} productName={productName} />
      )}

      <h2>{scoped("treatment menu")}</h2>
      {menu.state === "error" ? (
        <Failed what="treatment menu" message={menu.message} retry={menu.retry} />
      ) : menu.state === "loading" ? (
        <Loading what="treatment menu" rows={2} />
      ) : (
        <Menu menu={menu.data} productName={productName} />
      )}
    </section>
  );
}

type Names = (id: number) => string;

function Orders(props: { orders: Order[]; timezone: string; isBranch: boolean; productName: Names }) {
  const { orders, timezone, isBranch, productName } = props;
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(orders.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;

  return (
    <>
      <p className="muted">Times are shown in {timezone} time.</p>
      {orders.length === 0 ? (
        <p className="muted">
          {isBranch ? "No orders placed by this branch." : "No orders on this account."}{isBranch && " Head office may order on its behalf."}
        </p>
      ) : (
        <div className="panel">
          <table className="orders">
            <thead>
              <tr>
                <th>Placed</th>
                <th>Kind</th>
                <th>Lines</th>
                <th className="number">Total</th>
              </tr>
            </thead>
            <tbody>
              {orders.slice(first, first + PAGE_SIZE).map((order) => (
                <tr key={order.id}>
                  <td className="date-cell" data-label="Placed">{formatPlacedAt(order.placedAt, timezone)}</td>
                  <td data-label="Kind">{order.kind === "sale" ? "Sale" : "Return"}</td>
                  <td data-label="Lines">
                    {order.lines.map((line) => `${line.qty} x ${productName(line.productId)}`).join(", ")}
                  </td>
                  <td className="number" data-label="Total">{formatPence(orderTotal(order))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <nav className="pager" aria-label="Order pages">
            <span aria-live="polite">
              {first + 1} to {Math.min(first + PAGE_SIZE, orders.length)} of {orders.length}
            </span>
            <button className="ghost" disabled={current === 1} onClick={() => setPage(current - 1)}>
              Previous
            </button>
            <span>
              Page {current} of {pages}
            </span>
            <button className="ghost" disabled={current === pages} onClick={() => setPage(current + 1)}>
              Next
            </button>
          </nav>
        </div>
      )}
    </>
  );
}

function Menu({ menu, productName }: { menu: MenuTreatment[]; productName: Names }) {
  return (
    <>
      {menu.length === 0 ? (
        <p className="muted">No treatments on the menu.</p>
      ) : (
        <div className="panel">
          <table className="menu">
            <thead>
              <tr>
                <th>Treatment</th>
                <th>Products</th>
                <th>Added</th>
                <th>Removed</th>
              </tr>
            </thead>
            <tbody>
              {menu.map((treatment) => (
                <tr key={treatment.id}>
                  <td data-label="Treatment">{treatment.name}</td>
                  <td data-label="Products">{treatment.productIds.map(productName).join(", ")}</td>
                  <td className="date-cell" data-label="Added">{formatDay(treatment.addedOn)}</td>
                  <td className="date-cell" data-label="Removed">
                    {treatment.removedOn ? formatDay(treatment.removedOn) : "Still offered"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
