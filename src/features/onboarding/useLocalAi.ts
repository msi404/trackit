import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { localAiEnabled, setLocalAi } from "@/services/localAi";

const key = ["local-ai"] as const;

export const useLocalAiSetting = () =>
  useQuery({
    queryKey: key,
    queryFn: localAiEnabled,
    networkMode: "always",
    staleTime: Infinity,
    retry: false,
  });

export const useLocalAi = () => {
  const client = useQueryClient();
  const setting = useLocalAiSetting();
  const save = useMutation({
    mutationFn: setLocalAi,
    networkMode: "always",
    onSuccess: (enabled) => {
      client.setQueryData(key, enabled);
      if (!enabled) {
        void client.invalidateQueries({
          queryKey: ["story-models"],
          refetchType: "none",
        });
      }
    },
  });
  return {
    enabled: setting.data === true,
    loading: setting.isPending,
    saving: save.isPending,
    change: save.mutate,
    error: setting.error ?? save.error,
    retry: setting.isError ? () => void setting.refetch() : undefined,
  };
};
