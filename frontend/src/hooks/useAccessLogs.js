import { useQuery } from "@tanstack/react-query";
import accessLogApi from "../api/accessLogApi";

export const useIntegrationFeatures = () =>
  useQuery({
    queryKey: ["access-logs", "features"],
    queryFn: async () => (await accessLogApi.features()).data?.data || { externalApi: true, managementLinks: true },
    staleTime: 60 * 1000,
  });

export const useAccessLogs = (params) =>
  useQuery({
    queryKey: ["access-logs", "list", params],
    queryFn: async () => (await accessLogApi.list(params)).data?.data || { rows: [], total: 0, totalPages: 0 },
    placeholderData: (prev) => prev,
  });

export const useAccessSummary = (params) =>
  useQuery({
    queryKey: ["access-logs", "summary", params],
    queryFn: async () => (await accessLogApi.summary(params)).data?.data,
    staleTime: 30 * 1000,
  });
