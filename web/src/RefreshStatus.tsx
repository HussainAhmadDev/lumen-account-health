type Props = {
  updatedAt: number;
  refreshing?: boolean;
  onRefresh: () => void;
  intervalMinutes?: number;
};

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Describes the freshness of the API result without implying push-based updates. */
export function RefreshStatus({
  updatedAt,
  refreshing = false,
  onRefresh,
  intervalMinutes = 4,
}: Props) {
  return (
    <div className="refresh-status" aria-live="polite">
      <div className="refresh-status-copy">
        <span className={`refresh-indicator${refreshing ? " refreshing" : ""}`} aria-hidden="true" />
        <span className="refresh-status-title">
          {refreshing ? "Refreshing data…" : `Last checked ${timeFormatter.format(new Date(updatedAt))}`}
        </span>
        <span className="refresh-status-detail">
          Morning snapshot · orders placed through 06:00 in each salon's local time · checks every {intervalMinutes} minutes
        </span>
      </div>
      <button className="refresh-button" type="button" onClick={onRefresh} disabled={refreshing}>
        {refreshing ? "Refreshing…" : "Refresh now"}
      </button>
    </div>
  );
}
