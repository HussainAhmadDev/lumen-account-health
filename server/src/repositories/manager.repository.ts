import type { DatabaseSync } from "node:sqlite";
import type { ManagerInfo } from "../../../shared/src/types.ts";

/** Looks up a manager by their API token. */
export function findManagerByToken(
  db: DatabaseSync,
  token: string,
): ManagerInfo | undefined {
  const row = db
    .prepare("SELECT id, name, role FROM manager WHERE token = ?")
    .get(token) as ManagerInfo | undefined;

  return row;
}
