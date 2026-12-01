import { useQuery } from "@tanstack/react-query";
import { isSupabaseConfigured, requireSupabase } from "../lib/supabase";
import { checkDatabaseReadiness } from "../lib/database-readiness";

export default function useBackendStatus() {
  const query = useQuery({
    queryKey: ["database-readiness"],
    enabled: isSupabaseConfigured,
    queryFn: () => checkDatabaseReadiness(requireSupabase()),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  return {
    ...query,
    status: !isSupabaseConfigured ? "unconfigured" : query.data || "checking",
  };
}
