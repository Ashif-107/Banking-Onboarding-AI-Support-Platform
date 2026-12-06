// src/hooks/useApiClient.ts
// Client hook providing Clerk-authenticated API methods

"use client";

import { useMemo } from "react";
import { useAuth } from "@clerk/nextjs";
import { buildApiModules, createAuthorizedClient } from "@/lib/api/client";

export function useApiClient() {
  const { getToken } = useAuth();

  return useMemo(() => {
    const client = createAuthorizedClient(getToken);
    return {
      client,
      api: buildApiModules(client),
      getToken,
    };
  }, [getToken]);
}
