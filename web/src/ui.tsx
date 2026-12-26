import type { ReactNode } from "react";
import type { Level, Status } from "../../shared/src/types.ts";
import { STATUS_LABEL } from "./labels.ts";

const SHAPE: Record<Level | "none", string> = { risk: "\u25B2", watch: "\u25C6", ok: "\u2713", none: "\u2013" };
const LEVEL_OF: Record<Status, Level> = { at_risk: "risk", watch: "watch", healthy: "ok" };

/** A shape per severity, so status never depends on colour alone. The text beside it names it. */
export function Mark({ level }: { level: Level | null }) {
  return (
    <i className="mark" aria-hidden="true">
      {SHAPE[level ?? "none"]}
    </i>
  );
}

export function Badge({ status }: { status: Status }) {
  return (
    <span className={`badge ${status}`}>
      <Mark level={LEVEL_OF[status]} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export function Notice({ title, children, error }: { title: string; children?: ReactNode; error?: boolean }) {
  return (
    <div className={error ? "notice error" : "notice"} role={error ? "alert" : "status"}>
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function Failed({ what, message, retry }: { what: string; message: string; retry: () => void }) {
  return (
    <Notice title={`Could not load ${what}`} error>
      <span>{message}</span>
      <button className="ghost" onClick={retry}>
        Retry {what}
      </button>
    </Notice>
  );
}

export function Loading({ what, rows = 1 }: { what: string; rows?: number }) {
  return (
    <div className="skeletons" role="status" aria-label={`Loading ${what}`}>
      {Array.from({ length: rows }, (_, n) => (
        <div className="skeleton" key={n} />
      ))}
    </div>
  );
}
