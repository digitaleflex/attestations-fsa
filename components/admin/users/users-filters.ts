import type {
  UsersFilters,
  UsersPeriodFilter,
  UsersRoleFilter,
  UsersStatusFilter,
  UsersVerifiedFilter,
} from "./UsersFilterBar";
import type { SortDirection, SortField } from "./users-table-parts";

const VALID_SORTS: SortField[] = ["name", "email", "createdAt", "updatedAt"];
const VALID_STATUS: UsersStatusFilter[] = ["", "ACTIVE", "BLOCKED", "SUSPENDED"];
const VALID_ROLES: UsersRoleFilter[] = ["", "admin", "user"];
const VALID_VERIFIED: UsersVerifiedFilter[] = ["", "true", "false"];
const VALID_PERIODS: UsersPeriodFilter[] = ["", "today", "7d", "30d"];

export interface FiltersState extends UsersFilters {
  sort: SortField;
  direction: SortDirection;
  page: number;
}

export const DEFAULT_FILTERS: FiltersState = {
  q: "",
  status: "",
  role: "",
  verified: "",
  period: "",
  sort: "createdAt",
  direction: "desc",
  page: 1,
};

/** Convertit le preset de période en intervalle ISO (filtre createdAt). */
export function periodToRange(period: UsersPeriodFilter): { from?: string } {
  if (!period) return {};
  const now = new Date();
  if (period === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString() };
  }
  const days = period === "7d" ? 7 : 30;
  return { from: new Date(now.getTime() - days * 86_400_000).toISOString() };
}

function pick<T extends string>(raw: string, valid: T[], fallback: T): T {
  return valid.includes(raw as T) ? (raw as T) : fallback;
}

/** Filtres validés depuis l'URL (source de vérité partageable). */
export function parseFilters(params: { get(name: string): string | null }): FiltersState {
  return {
    q: params.get("q") || "",
    status: pick(params.get("status") || "", VALID_STATUS, ""),
    role: pick(params.get("role") || "", VALID_ROLES, ""),
    verified: pick(params.get("verified") || "", VALID_VERIFIED, ""),
    period: pick(params.get("period") || "", VALID_PERIODS, ""),
    sort: pick(params.get("sort") || "", VALID_SORTS, "createdAt"),
    direction: params.get("direction") === "asc" ? "asc" : "desc",
    page: Math.max(1, parseInt(params.get("page") || "1", 10) || 1),
  };
}

/** Query string de l'API `/api/users` pour un jeu de filtres. */
export function buildApiParams(f: FiltersState): URLSearchParams {
  const params = new URLSearchParams();
  params.set("page", String(f.page));
  if (f.q) params.set("q", f.q);
  if (f.status) params.set("status", f.status);
  if (f.role) params.set("role", f.role);
  if (f.verified) params.set("verified", f.verified);
  const { from } = periodToRange(f.period);
  if (from) params.set("from", from);
  params.set("sort", f.sort);
  params.set("direction", f.direction);
  return params;
}

/** Query string de l'URL de la page (valeurs par défaut omises). */
export function buildUrlQuery(merged: FiltersState): string {
  const params = new URLSearchParams();
  if (merged.q) params.set("q", merged.q);
  if (merged.status) params.set("status", merged.status);
  if (merged.role) params.set("role", merged.role);
  if (merged.verified) params.set("verified", merged.verified);
  if (merged.period) params.set("period", merged.period);
  if (merged.sort !== "createdAt" || merged.direction !== "desc") {
    params.set("sort", merged.sort);
    params.set("direction", merged.direction);
  }
  if (merged.page > 1) params.set("page", String(merged.page));
  return params.toString();
}
