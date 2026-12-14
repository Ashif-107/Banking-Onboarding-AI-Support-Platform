// src/lib/api/client.ts
// Axios client helpers for communicating with the .NET 8 backend API

import axios, { AxiosInstance } from "axios";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000";

export const apiClient = axios.create({
  baseURL: API_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 30000,
});

/**
 * Creates an Axios instance that attaches a fresh Clerk JWT token to every request.
 */
export function createAuthorizedClient(getToken: () => Promise<string | null>): AxiosInstance {
  const instance = axios.create({
    baseURL: API_URL,
    headers: {
      "Content-Type": "application/json",
    },
    timeout: 30000,
  });

  instance.interceptors.request.use(async (config) => {
    const token = await getToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  return instance;
}

export function buildApiModules(client: AxiosInstance = apiClient) {
  return {
    auth: {
      syncUser: (data: { clerkUserId: string; email: string; phone?: string | null }) =>
        client.post("/api/users/sync", data),
      getProfile: () => client.get("/api/users/profile"),
      updateProfile: (data: unknown) => client.put("/api/users/profile", data),
    },
    kyc: {
      getStatus: () => client.get("/api/kyc/status"),
      getUploadUrl: (docType: string, fileName: string, mimeType: string) =>
        client.post("/api/kyc/upload-url", { docType, fileName, mimeType }),
      confirmUpload: (data: {
        docType: string;
        r2ObjectKey: string;
        ocrText?: string;
        ocrConfidence?: number;
        faceDetected?: boolean;
        extractedFields?: Record<string, string>;
      }) => client.post("/api/kyc/documents", data),
      submit: () => client.post("/api/kyc/submit"),
    },
    products: {
      getAll: () => client.get("/api/products"),
      getById: (id: string) => client.get(`/api/products/${id}`),
      getByCode: (code: string) => client.get(`/api/products/by-code/${code}`),
      screenEligibility: (idOrCode: string, profileData: unknown) =>
        client.post(`/api/products/${idOrCode}/screen`, { profileData }),
    },
    applications: {
      create: (data: {
        productId: string;
        formData: unknown;
        aiEligibilityScore?: number;
        aiEligibilityReason?: string;
      }) => client.post("/api/applications", data),
      getAll: () => client.get("/api/applications"),
      getById: (id: string) => client.get(`/api/applications/${id}`),
      submit: (id: string) => client.post(`/api/applications/${id}/submit`),
      decide: (id: string, approved: boolean, reason?: string) =>
        client.post(`/api/applications/${id}/decision`, { approved, reason }),
      downloadCertificate: (id: string) =>
        client.get(`/api/applications/${id}/certificate`, { responseType: "blob" }),
    },
    notifications: {
      getAll: () => client.get("/api/notifications"),
      markRead: (id: string) => client.patch(`/api/notifications/${id}/read`),
      markAllRead: () => client.patch("/api/notifications/read-all"),
      delete: (id: string) => client.delete(`/api/notifications/${id}`),
    },
    tickets: {
      create: (data: { subject: string; rawText: string; channel: string }) =>
        client.post("/api/tickets", data),
      getAll: (params?: { status?: string; q?: string; page?: number }) =>
        client.get("/api/tickets", { params }),
      getMine: () => client.get("/api/tickets/my"),
      getAnalytics: () => client.get("/api/tickets/analytics"),
      getById: (id: string) => client.get(`/api/tickets/${id}`),
      summarize: (id: string) => client.post(`/api/tickets/${id}/summarize`),
      getSuggestedResponses: (id: string) =>
        client.get(`/api/tickets/${id}/responses/suggest`),
      sendResponse: (id: string, data: { finalResponse: string; tone: string; aiDraft?: string }) =>
        client.post(`/api/tickets/${id}/responses`, data),
      updateStatus: (id: string, status: string) =>
        client.patch(`/api/tickets/${id}/status`, { status }),
      getNBA: (id: string) => client.get(`/api/tickets/${id}/nba`),
      logNBAAction: (
        id: string,
        data: { actionType: string; actionData?: unknown; predictionScore?: number }
      ) => client.post(`/api/tickets/${id}/nba/log`, data),
    },
    agentReview: {
      getPending: () => client.get("/api/agent/reviews"),
      reviewKyc: (kycRecordId: string, approved: boolean, reason?: string) =>
        client.post(`/api/agent/reviews/kyc/${kycRecordId}`, { approved, reason }),
      reviewApplication: (applicationId: string, approved: boolean, reason?: string) =>
        client.post(`/api/agent/reviews/applications/${applicationId}`, { approved, reason }),
    },
  };
}

const defaultModules = buildApiModules(apiClient);
export const authApi = defaultModules.auth;
export const kycApi = defaultModules.kyc;
export const productsApi = defaultModules.products;
export const applicationsApi = defaultModules.applications;
export const notificationsApi = defaultModules.notifications;
export const ticketsApi = defaultModules.tickets;
export const agentReviewApi = defaultModules.agentReview;
