import type { Account, HealthView, ManagerInfo, Health, MenuTreatment, Order, Product, Status, Worklist } from "../../shared/src/types.ts";

/** An API call that did not return 2xx. `code` is the `error` field of the response. */
export class ApiFailure extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

export type StatusCounts = Record<Status | "all", number>;
export type WorklistQuery = { asOf: string; page: number; status: Status | "all"; q: string; view: HealthView };

async function request(path: string, token: string): Promise<Response> {
  const response = await fetch(path, { headers: { "x-manager-token": token } });
  if (!response.ok) {
    let code = "request_failed";
    try {
      const body = (await response.json()) as { error?: string };
      code = body.error ?? code;
    } catch {
      // Not JSON: keep the default code.
    }
    throw new ApiFailure(response.status, code);
  }
  return response;
}

async function get<T>(path: string, token: string): Promise<T> {
  return (await (await request(path, token)).json()) as T;
}

const q = (asOf: string) => (asOf ? `?asOf=${asOf}` : "");

export const api = {
  me: (token: string) => get<ManagerInfo>("/api/managers/me", token),
  accounts: (token: string, asOf: string, ids: number[]) =>
    get<Account[]>(`/api/accounts?${new URLSearchParams({ ids: ids.join(","), ...(asOf && { asOf }) })}`, token),
  account: (token: string, id: number, asOf = "") => get<Account>(`/api/accounts/${id}${q(asOf)}`, token),
  chain: (token: string, id: number, asOf = "") => get<Account[]>(`/api/accounts/${id}/chain${q(asOf)}`, token),
  orders: (token: string, id: number, asOf = "") => get<Order[]>(`/api/accounts/${id}/orders${q(asOf)}`, token),
  menu: (token: string, id: number, asOf = "") => get<MenuTreatment[]>(`/api/accounts/${id}/menu${q(asOf)}`, token),
  health: (token: string, id: number, asOf: string, view: HealthView) => {
    const params = new URLSearchParams({ ...(asOf && { asOf }), view });
    return get<Health>(`/api/accounts/${id}/health?${params}`, token);
  },
  /** One page. Search and status are applied by the server to the whole book. */
  worklist: async (token: string, { asOf, page, status, q, view }: WorklistQuery) => {
    const params = new URLSearchParams({ page: String(page), view, ...(asOf && { asOf }), ...(q && { q }) });
    if (status !== "all") params.set("status", status);
    const response = await request(`/api/managers/me/worklist?${params}`, token);
    return {
      ...((await response.json()) as Worklist),
      counts: JSON.parse(response.headers.get("x-status-counts") ?? "null") as StatusCounts | null,
    };
  },
  products: (token: string) => get<Product[]>("/api/products", token),
};
