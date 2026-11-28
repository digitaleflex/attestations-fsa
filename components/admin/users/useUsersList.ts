"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import type { User } from "@/types";
import { buildApiParams, type FiltersState } from "./users-filters";

export interface UsersMeta {
  total: number;
  page: number;
  totalPages: number;
  limit: number;
}

export interface UsersStats {
  total: number;
  active: number;
  verified: number;
  unverified: number;
}

const EMPTY_META: UsersMeta = { total: 0, page: 1, totalPages: 1, limit: 20 };
const EMPTY_STATS: UsersStats = { total: 0, active: 0, verified: 0, unverified: 0 };

export const USERS_QUERY_KEY = "admin-users";
export const USERS_STATS_QUERY_KEY = "admin-users-stats";

/** Liste paginée + statistiques des utilisateurs (React Query). */
export function useUsersList(filters: FiltersState) {
  const usersQuery = useQuery({
    queryKey: [USERS_QUERY_KEY, filters],
    queryFn: async () => {
      const data = await apiFetch<{ items?: User[]; meta?: UsersMeta }>(
        `/api/users?${buildApiParams(filters).toString()}`,
        {},
        false,
      );
      return {
        items: Array.isArray(data?.items) ? data.items : [],
        meta: data?.meta || EMPTY_META,
      };
    },
  });

  const statsQuery = useQuery({
    queryKey: [USERS_STATS_QUERY_KEY],
    queryFn: async () => {
      const data = await apiFetch<Partial<UsersStats>>("/api/users/stats", {}, false);
      return {
        total: Number(data?.total ?? 0),
        active: Number(data?.active ?? 0),
        verified: Number(data?.verified ?? 0),
        unverified: Number(data?.unverified ?? 0),
      };
    },
  });

  return {
    users: usersQuery.data?.items ?? [],
    meta: usersQuery.data?.meta ?? EMPTY_META,
    stats: statsQuery.data ?? EMPTY_STATS,
    loading: usersQuery.isLoading,
    loadError: usersQuery.isError,
    refetch: usersQuery.refetch,
  };
}
