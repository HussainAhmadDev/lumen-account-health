import { DatePicker } from "./DatePicker.tsx";
import { useEffect, useRef, useState } from "react";
import type { Status } from "../../shared/src/types.ts";
import { api } from "./api.ts";
import type { HealthView } from "./api.ts";
import { Badge, capitalise, Failed, Loading, Mark, Notice } from "./ui.tsx";
import { LEVEL_LABEL, REASON_LABEL, STATUS_LABEL } from "./labels.ts";
import { useLoad } from "./useLoad.ts";

const COLUMNS = [
  ["coverage", "Coverage"],
  ["cadence", "Orders"],
  ["dropped", "Products"],
  ["revenue", "Spend"],
  ["tier", "Tier"],
] as const;

type Props = {
  token: string;
  asOf: string;
  onAsOf: (date: string) => void;
  onOpen: (accountId: number) => void;
  /** Goes up on each return from an account, so the list reloads behind what is on screen. */
  visit: number;
  view: HealthView;
  onView: (view: HealthView) => void;
};

export function WorklistPage({ token, asOf, onAsOf, onOpen, visit, view, onView }: Props) {
  const [filter, setFilter] = useState<Status | "all">("all");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // The page number belongs to one date, filter and search; changing any of them starts at page 1.
  const key = JSON.stringify([asOf, filter, search, view]);
  const [paging, setPaging] = useState({ key, page: 1 });
  const page = paging.key === key ? paging.page : 1;

  const result = useLoad(async () => {
    const worklist = await api.worklist(token, { asOf, page, status: filter, q: search, view });
    const ids = worklist.items.map((item) => item.accountId);
    const accounts = ids.length ? await api.accounts(token, asOf, ids) : [];
    return { worklist, names: new Map(accounts.map((a) => [a.id, a])) };
  }, [token, asOf, filter, search, page, visit, view], 4 * 60 * 1000);

  const data = result.state === "ready" ? result.data : null;
  const refreshing = result.state === "ready" && Boolean(result.refreshing);
  const counts = data?.worklist.counts;
  const list = data?.worklist;
  const pages = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;
  const filtered = filter !== "all" || search !== "";

  // The book can shrink between visits; never strand the reader on a page past the end.
  useEffect(() => {
    if (list && !refreshing && list.items.length === 0 && list.total > 0) setPaging({ key, page: 1 });
  }, [list, refreshing, key]);

  const top = useRef<HTMLDivElement>(null);
  function goTo(next: number) {
    setPaging({ key, page: next });
    top.current?.scrollIntoView({ block: "start" });
  }
  function reset() {
    setFilter("all");
    setQuery("");
    setSearch("");
  }

  return (
    <section>
      <div className="page-head">
        <h1>Who to visit</h1>
        <p className="muted">Most urgent salons first</p>
      </div>
      <div className="board">
        <aside className="toolbar" aria-label="Find salons">
          <div className="tabs view-switch" role="group" aria-label="Health data view">
            <button type="button" aria-pressed={view === "live"} onClick={() => onView("live")}>
              Live
            </button>
            <button type="button" aria-pressed={view === "morning"} onClick={() => onView("morning")}>
              07:00 morning
            </button>
          </div>
          <p className="hint">
            {view === "morning"
              ? "Includes orders placed by 06:00 in each salon's local time."
              : "Live data; new orders appear on the next refresh, within four minutes."}
          </p>
          <input
            type="search"
            aria-label="Search all salons by name or city"
            placeholder="Search salon or city…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <DatePicker value={asOf} onChange={onAsOf} />
          <div className="tabs" role="group" aria-label="Filter by status">
            {(["all", "at_risk", "watch", "healthy"] as const).map((tab) => (
              <button key={tab} className={tab} aria-pressed={filter === tab} onClick={() => setFilter(tab)}>
                <span>
                  {tab !== "all" && <Mark level={tab === "at_risk" ? "risk" : tab === "watch" ? "watch" : "ok"} />}
                  {tab === "all" ? "All salons" : STATUS_LABEL[tab]}
                </span>
                <b>{counts ? counts[tab] : ""}</b>
              </button>
            ))}
          </div>
          <p className="hint">Search and filters cover your whole book, not just this page.</p>
        </aside>

        <div className="content" ref={top}>
          {result.state === "loading" && <Loading what="worklist" rows={6} />}
          {result.state === "error" && <Failed what="worklist" message={result.message} retry={result.retry} />}
          {data && list && list.total === 0 && (
            <Notice title={filtered ? "No salons to show" : "No salons in your book on this date"}>
              {filtered && (
                <>
                  <span>No salon matches this search and status.</span>
                  <button className="ghost" onClick={reset}>
                    Reset search and filters
                  </button>
                </>
              )}
            </Notice>
          )}
          {data && list && list.items.length > 0 && (
            <div className={refreshing ? "stale" : ""} aria-busy={refreshing}>
              <p className="result-line" aria-live="polite">
                {list.total} {list.total === 1 ? "salon" : "salons"}
                {filtered ? " match" : ""}
                {filtered && (
                  <button className="link" onClick={reset}>
                    Reset
                  </button>
                )}
              </p>
              <div className="columns" aria-hidden="true">
                <span>Salon</span>
                {COLUMNS.map(([column, label]) => (
                  <span key={column}>{label}</span>
                ))}
              </div>
              <ol className="rows" start={(list.page - 1) * list.pageSize + 1}>
                {list.items.map((item, index) => {
                  const account = data.names.get(item.accountId);
                  return (
                    <li key={item.accountId}>
                      <button className={`row ${item.status}`} onClick={() => onOpen(item.accountId)}>
                        <span className="rank">{(list.page - 1) * list.pageSize + index + 1}</span>
                        <span className="who">
                          <span className="name-line">
                            <strong>{account?.name ?? `Salon ${item.accountId}`}</strong>
                            <Badge status={item.status} />
                          </span>
                          <small>
                            {account ? `${account.city}, ` : ""}
                            {capitalise(item.tier)} tier
                            {item.chainId !== null ? ", chain-wide figures" : ""}
                          </small>
                          {item.reasons.length > 0 && (
                            <span className="reasons">
                              {item.reasons.map((reason) => (
                                <span key={reason}>{REASON_LABEL[reason]}</span>
                              ))}
                            </span>
                          )}
                        </span>
                        {COLUMNS.map(([column, label]) => {
                          const level = item.signals[column].level;
                          return (
                            <span key={column} className={`cell ${level ?? "none"}`}>
                              <span className="cell-label">{label} </span>
                              <Mark level={level} />
                              {level === null ? "No data" : LEVEL_LABEL[level]}
                            </span>
                          );
                        })}
                      </button>
                    </li>
                  );
                })}
              </ol>
              {pages > 1 && (
                <nav className="pager" aria-label="Worklist pages">
                  <button className="ghost" disabled={refreshing || list.page === 1} onClick={() => goTo(list.page - 1)}>
                    Previous
                  </button>
                  <span>
                    Page {list.page} of {pages}
                  </span>
                  <button className="ghost" disabled={refreshing || list.page === pages} onClick={() => goTo(list.page + 1)}>
                    Next
                  </button>
                </nav>
              )}
              <p className="hint">Tier uses the last complete calendar quarter, net of returns.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
