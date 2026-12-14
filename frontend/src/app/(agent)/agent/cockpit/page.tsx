// src/app/(agent)/agent/cockpit/page.tsx
// Live AI Agent Cockpit — real-time ticket queue, churn watchlist & pending reviews

"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useApiClient } from "@/hooks/useApiClient";
import { useSignalR } from "@/lib/websocket/useSignalR";

interface TicketSummaryItem {
  id: string;
  subject?: string;
  channel: string;
  status: string;
  sentimentLabel?: string;
  churnRisk?: number;
  complexityScore?: number;
  tags?: string[];
  aiSummary?: string;
  createdAt: string;
  customerEmail?: string;
}

interface AnalyticsData {
  totalTickets: number;
  openCount: number;
  inProgressCount: number;
  resolvedCount: number;
  highChurnCount: number;
  avgComplexity: number;
  nbaAdoptionRate: number;
  highRiskTickets: Array<{
    id: string;
    subject?: string;
    churnRisk?: number;
    sentimentLabel?: string;
    customerEmail: string;
  }>;
}

export default function CockpitPage() {
  const { api, getToken } = useApiClient();
  const [tickets, setTickets] = useState<TicketSummaryItem[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [pendingReviewsCount, setPendingReviewsCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  const loadCockpit = useCallback(async () => {
    try {
      const [ticketsRes, analyticsRes, reviewsRes] = await Promise.allSettled([
        api.tickets.getAll({ page: 1 }),
        api.tickets.getAnalytics(),
        api.agentReview.getPending(),
      ]);

      if (ticketsRes.status === "fulfilled") {
        setTickets(ticketsRes.value.data?.data ?? []);
      }
      if (analyticsRes.status === "fulfilled") {
        setAnalytics(analyticsRes.value.data);
      }
      if (reviewsRes.status === "fulfilled") {
        const kycs = reviewsRes.value.data?.pendingKycs?.length ?? 0;
        const apps = reviewsRes.value.data?.pendingApps?.length ?? 0;
        setPendingReviewsCount(kycs + apps);
      }
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCockpit();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadCockpit]);

  const { state: wsState } = useSignalR(getToken, {
    onTicketUpdate: () => {
      void loadCockpit();
    },
  });

  const openQueue = tickets.filter((t) => t.status !== "resolved" && t.status !== "closed").slice(0, 5);

  return (
    <div className="max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-xl font-bold text-white">AI Agent Cockpit</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            Real-time AI summarization, sentiment risk scoring, policy-grounded drafts & Next-Best Actions
          </p>
        </div>
        <div className="flex items-center gap-4">
          {pendingReviewsCount > 0 && (
            <Link
              href="/agent/analytics"
              className="bg-amber-500/20 border border-amber-500/50 text-amber-300 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-amber-500/30"
            >
              ⏳ {pendingReviewsCount} Pending KYC/App Reviews →
            </Link>
          )}
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                wsState === "connected" ? "bg-green-400 animate-pulse" : "bg-emerald-400"
              }`}
            />
            <span className="text-green-400 text-sm font-medium">
              {wsState === "connected" ? "Live AI & SignalR Active" : "AI Engine Ready"}
            </span>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {[
          { label: "Open & Active Tickets", value: String((analytics?.openCount ?? 0) + (analytics?.inProgressCount ?? 0)), icon: "🎫" },
          { label: "Avg Complexity (1–10)", value: analytics?.avgComplexity ? `${analytics.avgComplexity}` : "—", icon: "🧠" },
          { label: "High Churn Watchlist", value: String(analytics?.highChurnCount ?? 0), icon: "🚨" },
          { label: "NBA Adoption Rate", value: `${analytics?.nbaAdoptionRate ?? 0}%`, icon: "🎯" },
        ].map((stat) => (
          <div key={stat.label} className="bg-slate-800 rounded-xl border border-slate-700 p-4">
            <div className="text-2xl mb-2">{stat.icon}</div>
            <div className="text-2xl font-bold text-white">{stat.value}</div>
            <div className="text-slate-400 text-xs">{stat.label}</div>
          </div>
        ))}
      </div>

      {/* Main Grid */}
      <div className="grid md:grid-cols-2 gap-5 mb-6">
        {/* Live Ticket Queue */}
        <div className="bg-slate-800 rounded-2xl border border-slate-700 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-white">🎫 Priority Ticket Queue</h2>
            <Link href="/agent/tickets" className="text-blue-400 text-xs hover:text-blue-300">
              View all ({analytics?.totalTickets ?? tickets.length}) →
            </Link>
          </div>

          {loading ? (
            <div className="py-10 text-center text-slate-400 text-sm">Loading ticket queue...</div>
          ) : openQueue.length === 0 ? (
            <div className="text-center py-8 text-slate-400">
              <div className="text-4xl mb-2">🎉</div>
              <p className="text-sm">No open tickets right now.</p>
              <p className="text-xs text-slate-500 mt-1">
                Customers can raise tickets from the Support page in the Customer Portal.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {openQueue.map((t) => (
                <Link
                  key={t.id}
                  href={`/agent/tickets/${t.id}`}
                  className="block p-3.5 bg-slate-700/50 hover:bg-slate-700 border border-slate-600/60 rounded-xl transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <p className="text-sm font-semibold text-white truncate">
                      {t.subject || "Customer Inquiry"}
                    </p>
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded capitalize font-medium ${
                        t.sentimentLabel === "negative"
                          ? "bg-red-900/60 text-red-300"
                          : t.sentimentLabel === "positive"
                          ? "bg-emerald-900/60 text-emerald-300"
                          : "bg-slate-600 text-slate-200"
                      }`}
                    >
                      {t.sentimentLabel ?? "neutral"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>{t.customerEmail ?? "Customer"} · {t.channel}</span>
                    <span className="text-amber-300 font-medium">
                      Churn Risk: {Math.round((t.churnRisk ?? 0) * 100)}%
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* AI Capabilities */}
        <div className="bg-slate-800 rounded-2xl border border-slate-700 p-5">
          <h2 className="font-semibold text-white mb-4">🤖 AI Assistant Modules</h2>
          <div className="space-y-3">
            {[
              {
                icon: "📝",
                title: "Ticket Summarization",
                desc: "Groq Llama 3.3 70B condenses issues with auto-tags & complexity 1–10",
                badge: "Active",
              },
              {
                icon: "✍️",
                title: "3-Tone Suggested Responses",
                desc: "Formal, Empathetic & Concise drafts grounded in banking policy chunks",
                badge: "Active",
              },
              {
                icon: "😤",
                title: "Sentiment & Emotion Detection",
                desc: "HuggingFace RoBERTa emotions + automated churn-risk scoring",
                badge: "Active",
              },
              {
                icon: "🎯",
                title: "One-Click Next-Best Actions",
                desc: "Ranked fee waivers, callbacks, escalations & retention offers logged to DB",
                badge: "Active",
              },
            ].map((cap) => (
              <div key={cap.title} className="flex items-start gap-3 p-3 bg-slate-700/50 rounded-lg">
                <span className="text-xl">{cap.icon}</span>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-white">{cap.title}</p>
                    <span className="text-xs bg-green-900/50 text-green-400 px-1.5 py-0.5 rounded">
                      {cap.badge}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">{cap.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* High Churn Risk Alert */}
      <div className="bg-red-900/30 border border-red-700/50 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl">🚨</span>
            <h2 className="font-semibold text-red-300">High Churn Risk Customers</h2>
          </div>
          <Link href="/agent/analytics" className="text-xs text-red-300 hover:underline">
            Open Analytics →
          </Link>
        </div>

        {!analytics?.highRiskTickets?.length ? (
          <p className="text-slate-400 text-sm">
            No high-risk customers detected. Automated sentiment monitoring is active.
          </p>
        ) : (
          <div className="grid md:grid-cols-2 gap-3">
            {analytics.highRiskTickets.map((hr) => (
              <Link
                key={hr.id}
                href={`/agent/tickets/${hr.id}`}
                className="flex items-center justify-between bg-slate-900/60 border border-red-700/40 rounded-xl p-3 hover:border-red-500 transition-colors"
              >
                <div className="min-w-0 pr-3">
                  <p className="text-sm font-semibold text-white truncate">{hr.subject || "Urgent Issue"}</p>
                  <p className="text-xs text-slate-400 truncate">{hr.customerEmail}</p>
                </div>
                <span className="bg-red-600 text-white text-xs font-bold px-2.5 py-1 rounded-lg shrink-0">
                  {Math.round((hr.churnRisk ?? 0) * 100)}% Risk
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
