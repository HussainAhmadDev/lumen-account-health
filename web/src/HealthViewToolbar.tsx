import type { HealthView } from "../../shared/src/types.ts";

type Props = {
  view: HealthView;
  onChange: (view: HealthView) => void;
  updatedAt?: number;
  refreshing: boolean;
  onRefresh: () => void;
};

function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(timestamp));
}

export function HealthViewToolbar({ view, onChange, updatedAt, refreshing, onRefresh }: Props) {
  return (
    <section className="health-view-toolbar" aria-label="Health calculation view">
      <div className="health-view-switch" role="group" aria-label="Choose health view">
        <button
          type="button"
          className={view === "morning" ? "selected" : ""}
          aria-pressed={view === "morning"}
          onClick={() => onChange("morning")}
        >
          Morning Snapshot
        </button>
        <button
          type="button"
          className={view === "live" ? "selected" : ""}
          aria-pressed={view === "live"}
          onClick={() => onChange("live")}
        >
          Live View
        </button>
      </div>
      <div className="health-view-meta">
        <span>{updatedAt ? `Last checked ${formatTime(updatedAt)}` : "Waiting for first update"}</span>
        <span>Auto-refresh every 4 minutes</span>
        <button type="button" className="ghost refresh-button" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh now"}
        </button>
      </div>
      <p className="hint">
        {view === "morning"
          ? "Morning Snapshot includes orders placed up to 06:00 in each salon's local time."
          : "Live View includes all orders placed on the selected date, including those after 06:00 local time."}
      </p>
    </section>
  );
}
