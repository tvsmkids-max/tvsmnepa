import axiosInstance from "./axiosInstance";

const accessLogApi = {
  features: () => axiosInstance.get("/access-logs/features"),
  list: (params) => axiosInstance.get("/access-logs", { params }),
  summary: (params) => axiosInstance.get("/access-logs/summary", { params }),
  exportCsv: (params) => axiosInstance.get("/access-logs/export", { params, responseType: "blob" }),
};

export default accessLogApi;
