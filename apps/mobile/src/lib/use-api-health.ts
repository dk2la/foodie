import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export function useApiHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: async () => {
      const res = await api.health.$get();
      if (!res.ok) throw new Error(`Health check failed with HTTP ${res.status}`);
      return res.json();
    },
  });
}
