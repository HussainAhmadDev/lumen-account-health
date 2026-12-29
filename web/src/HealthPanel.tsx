import type { Health, Level } from "../../shared/src/types.ts";
import { formatPence } from "./format.ts";
import { LEVEL_LABEL, REASON_LABEL } from "./labels.ts";
import { Badge, capitalise, Mark } from "./ui.tsx";

type Props = { health: Health; isBranch: boolean; productName: (id: number) => string };

export function HealthPanel({ health, isBranch, productName }: Props) {
  const { status, tier, chainId, signals, reasons } = health;
  const { coverage, cadence, dropped, revenue } = signals;
  const chain = chainId !== null;
  const needed = coverage.covered.length + coverage.missing.length;
  const most = Math.max(revenue.currentPence, revenue.previousPence, 1);
  const change = revenue.change === null ? null : Math.round(revenue.change * 100);

  const card = (name: string, level: Level | null, detail: string, extra?: React.ReactNode) => (
    <li className={level ?? "none"}>
      <span className="signal-name">{name}</span>
      <strong>
        <Mark level={level} />
        {level === null ? "Not enough data" : LEVEL_LABEL[level]}
      </strong>
      <span>{detail}</span>
      {extra}
    </li>
  );
  const bar = (share: number) => (
    <span className="track" aria-hidden="true">
      <span style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
    </span>
  );
  const products = (ids: number[], empty: string) =>
    ids.length === 0 ? (
      <p className="muted">{empty}</p>
    ) : (
      <ul className="products">
        {ids.map((id) => (
          <li key={id}>
            {productName(id)}
            {coverage.missing.includes(id) && dropped.products.includes(id) && <small>Stopped buying</small>}
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <h2>{chain ? "Chain-wide health" : "Health"}</h2>
      {chain && (
        <p className="muted">
          Combines orders and menus from head office and every branch. The order history and treatment menu further down
          are for this {isBranch ? "branch" : "head office"} only.
        </p>
      )}
      <div className={`verdict ${status}`}>
        <Badge status={status} />
        <p>
          <strong>{reasons.length ? reasons.map((r) => REASON_LABEL[r]).join(", ") : "No warning signs"}</strong>
          <span>{capitalise(tier)} tier on the last complete calendar quarter</span>
        </p>
      </div>
      <ul className="signals">
        {card(
          "Coverage",
          coverage.level,
          coverage.ratio === null
            ? "The menu needs no products we sell"
            : `${coverage.covered.length} of ${needed} menu products bought from us (${Math.round(coverage.ratio * 100)}%)`,
          coverage.ratio !== null && bar(coverage.ratio),
        )}
        {card(
          "Order timing",
          cadence.level,
          cadence.daysSinceLastOrder === null
            ? "No orders yet"
            : `${cadence.daysSinceLastOrder} days since last order${cadence.usualGapDays === null ? "" : `, usually every ${cadence.usualGapDays}`}`,
        )}
        {card(
          "Dropped products",
          dropped.level,
          `${dropped.products.length} no longer bought`,
        )}
        {card(
          "Spend, last 90 days",
          revenue.level,
          change === null ? "No earlier spend to compare" : change === 0 ? "Unchanged" : `${change < 0 ? "Down" : "Up"} ${Math.abs(change)}%`,
          <>
            {(
              [
                ["Last 90 days", revenue.currentPence],
                ["90 days before", revenue.previousPence],
              ] as const
            ).map(([label, pence]) => (
              <span className="amount" key={label}>
                <span>{label}</span>
                <b>{formatPence(pence)}</b>
                {bar(pence / most)}
              </span>
            ))}
            <small>Spend is net of returns. Closures are not adjusted.</small>
          </>,
        )}
        {card(
          "Tier (calendar quarter)",
          signals.tier.level,
          `${capitalise(signals.tier.current)} in the last complete quarter, ${capitalise(signals.tier.previous)} in the quarter before`,
        )}
      </ul>
      <div className="opportunities">
        <section>
          <h3>Products to pitch{chain ? " across this chain" : ""}</h3>
          {products(coverage.missing, "Nothing to pitch.")}
        </section>
        <section>
          <h3>Products to win back{chain ? " across this chain" : ""}</h3>
          {products(dropped.products, "Nothing to win back.")}
        </section>
      </div>
    </>
  );
}
