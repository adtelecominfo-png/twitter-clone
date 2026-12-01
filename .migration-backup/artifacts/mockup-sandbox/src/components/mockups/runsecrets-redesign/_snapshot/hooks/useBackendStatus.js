// This isolated canvas copy has no backend or credentials.
export default function useBackendStatus() {
  return { status: "ready", isLoading: false, isFetching: false, refetch: async () => {} };
}
