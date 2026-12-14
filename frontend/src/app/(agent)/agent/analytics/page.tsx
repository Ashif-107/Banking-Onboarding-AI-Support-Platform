// src/app/(agent)/agent/analytics/page.tsx
// Agent Analytics Dashboard + Pending KYC & Application Review Console

"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { useApiClient } from "@/hooks/useApiClient";
import { Button } from "@/components/ui/button";

interface AnalyticsPayload {
  totalTickets: number;
  openCount: number;
  inProgressCount: number;
  resolvedCount: number;
  highChurnCount: number;
  avgComplexity: number;
  avgChurnRisk: number;
  sentimentBreakdown: { positive: number; neutral: number; negative: number };
  highRiskTickets: Array<{
    id: string;
    subject?: string;
    churnRisk?: number;
    sentimentLabel?: string;
    customerEmail: string;
  }>;
  nbaLogsCount: number;
  nbaAdoptionRate: number;
  totalResponses: number;
  editedResponses: number;
}

interface PendingKycItem {
  id: string;
  customerId: string;
  customerEmail: string;
  customerName?: string;
  panNumber?: string;
  status: string;
  documentCount: number;
  updatedAt: string;
}

interface PendingAppItem {
  id: string;
  productName: string;
  customerEmail: string;
  customerName?: string;
  status: string;
  currentStage?: string;
  aiEligibilityScore?: number;
  submittedAt?: string;
}

export default function AgentAnalyticsPage() {
  const { api } = useApiClient();
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [pendingKycs, setPendingKycs] = useState<PendingKycItem[]>([]);
  const [pendingApps, setPendingApps] = useState<PendingAppItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [analyticsRes, reviewsRes] = await Promise.allSettled([
        api.tickets.getAnalytics(),
        api.agentReview.getPending(),
      ]);

      if (analyticsRes.status === "fulfilled") {
        setAnalytics(analyticsRes.value.data);
      }
      if (reviewsRes.status === "fulfilled") {
        setPendingKycs(reviewsRes.value.data?.pendingKycs ?? []);
        setPendingApps(reviewsRes.value.data?.pendingApps ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const handleReviewKyc = async (id: string, approved: boolean) => {
    setBusyId(id);
    setNotice(null);
    try {
      await api.agentReview.reviewKyc(
        id,
        approved,
        approved ? undefined : "Please upload clearer PAN and Aadhaar photos."
      );
      setNotice(`KYC record ${approved ? "approved (Level 3 unlocked)" : "rejected"} and customer notified.`);
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewApp = async (id: string, approved: boolean) => {
    setBusyId(id);
    setNotice(null);
    try {
      await api.agentReview.reviewApplication(
        id,
        approved,
        approved ? undefined : "Underwriting income policy threshold not met."
      );
      setNotice(`Application ${approved ? "approved" : "declined"} and customer notified.`);
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const sentimentData = [
    { name: "Positive", value: analytics?.sentimentBreakdown?.positive ?? 0, color: "#10b981" },
    { name: "Neutral", value: analytics?.sentimentBreakdown?.neutral ?? 0, color: "#64748b" },
    { name: "Negative", value: analytics?.sentimentBreakdown?.negative ?? 0, color: "#ef4444" },
  ];

  const statusData = [
    { name: "Open", count: analytics?.openCount ?? 0, color: "#f59e0b" },
    { name: "In Progress", count: analytics?.inProgressCount ?? 0, color: "#3b82f6" },
    { name: "Resolved", count: analytics?.resolvedCount ?? 0, color: "#10b981" },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Sentiment Analytics & Review Console</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            AI support telemetry, churn alerts, and pending KYC / product underwriting queue
          </p>
        </div>
        <Button
          onClick={() => void loadData()}
          variant="outline"
          className="border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs cursor-pointer"
        >
          ↻ Refresh Metrics
        </Button>
      </div>

      {notice && (
        <div className="bg-emerald-900/40 border border-emerald-600/60 text-emerald-200 text-xs px-4 py-3 rounded-xl">
          ✓ {notice}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Total Tickets", value: String(analytics?.totalTickets ?? 0), icon: "🎫" },
          { label: "Avg Churn Risk", value: `${Math.round((analytics?.avgChurnRisk ?? 0) * 100)}%`, icon: "⚡" },
          { label: "NBA Actions Executed", value: String(analytics?.nbaLogsCount ?? 0), icon: "🎯" },
          { label: "AI Drafts Sent", value: String(analytics?.totalResponses ?? 0), icon: "✍️" },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-slate-800 border border-slate-700 rounded-xl p-4">
            <div className="text-2xl mb-1">{kpi.icon}</div>
            <div className="text-2xl font-bold text-white">{kpi.value}</div>
            <div className="text-xs text-slate-400">{kpi.label}</div>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5">
          <h2 className="font-semibold text-white text-sm mb-4">Customer Sentiment Distribution</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={sentimentData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={4}>
                  {sentimentData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-4 text-xs text-slate-300">
            {sentimentData.map((s) => (
              <span key={s.name} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                {s.name}: {s.value}
              </span>
            ))}
          </div>
        </div>

        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5">
          <h2 className="font-semibold text-white text-sm mb-4">Ticket Resolution Funnel</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statusData}>
                <XAxis dataKey="name" tick={{ fill: "#cbd5e1", fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 12 }} />
                <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: 12 }} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {statusData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Pending KYC & Application Underwriting Queue */}
      <div className="grid md:grid-cols-2 gap-6">
        {/* Pending KYC */}
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-4">
          <h2 className="font-semibold text-white text-sm">🪪 Pending KYC Reviews ({pendingKycs.length})</h2>
          {loading ? (
            <p className="text-xs text-slate-400">Loading...</p>
          ) : pendingKycs.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No KYC submissions waiting for review.</p>
          ) : (
            <div className="space-y-3">
              {pendingKycs.map((k) => (
                <div key={k.id} className="bg-slate-900/70 border border-slate-700 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">{k.customerName || k.customerEmail}</p>
                      <p className="text-xs text-slate-400">
                        PAN: {k.panNumber || "Pending"} · {k.documentCount} docs uploaded
                      </p>
                    </div>
                    <span className="text-[11px] bg-amber-900/50 text-amber-300 px-2 py-0.5 rounded capitalize">
                      {k.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={busyId === k.id}
                      onClick={() => void handleReviewKyc(k.id, true)}
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs cursor-pointer"
                    >
                      ✓ Approve KYC
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === k.id}
                      onClick={() => void handleReviewKyc(k.id, false)}
                      className="flex-1 border-red-700 text-red-300 bg-red-950/30 hover:bg-red-900/50 text-xs cursor-pointer"
                    >
                      ✗ Reject
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pending Product Applications */}
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-4">
          <h2 className="font-semibold text-white text-sm">📋 Pending Product Applications ({pendingApps.length})</h2>
          {loading ? (
            <p className="text-xs text-slate-400">Loading...</p>
          ) : pendingApps.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No product applications waiting for review.</p>
          ) : (
            <div className="space-y-3">
              {pendingApps.map((app) => (
                <div key={app.id} className="bg-slate-900/70 border border-slate-700 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">{app.productName}</p>
                      <p className="text-xs text-slate-400">
                        {app.customerName || app.customerEmail}
                        {app.aiEligibilityScore != null ? ` · AI Score: ${app.aiEligibilityScore}/100` : ""}
                      </p>
                    </div>
                    <span className="text-[11px] bg-blue-900/50 text-blue-300 px-2 py-0.5 rounded capitalize">
                      {app.status}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={busyId === app.id}
                      onClick={() => void handleReviewApp(app.id, true)}
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs cursor-pointer"
                    >
                      ✓ Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === app.id}
                      onClick={() => void handleReviewApp(app.id, false)}
                      className="flex-1 border-red-700 text-red-300 bg-red-950/30 hover:bg-red-900/50 text-xs cursor-pointer"
                    >
                      ✗ Decline
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* High Churn Tickets Quick Links */}
      {analytics?.highRiskTickets && analytics.highRiskTickets.length > 0 && (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5">
          <h2 className="font-semibold text-white text-sm mb-3">🚨 High Churn Risk Tickets</h2>
          <div className="space-y-2">
            {analytics.highRiskTickets.map((t) => (
              <Link
                key={t.id}
                href={`/agent/tickets/${t.id}`}
                className="flex items-center justify-between bg-slate-900/60 border border-slate-700 hover:border-red-500 rounded-xl p-3 text-xs"
              >
                <span className="text-white font-medium">{t.subject || "Urgent Ticket"} ({t.customerEmail})</span>
                <span className="text-red-400 font-bold">{Math.round((t.churnRisk ?? 0) * 100)}% Churn Risk →</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
