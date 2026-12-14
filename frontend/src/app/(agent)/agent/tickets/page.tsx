// src/app/(agent)/agent/tickets/page.tsx
// Filterable Agent Ticket Queue

"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useApiClient } from "@/hooks/useApiClient";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface TicketListItem {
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
  customerName?: string;
}

export default function AgentTicketsPage() {
  const { api } = useApiClient();
  const [tickets, setTickets] = useState<TicketListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.tickets.getAll({
        status: statusFilter === "all" ? undefined : statusFilter,
        q: search.trim() || undefined,
      });
      setTickets(res.data?.data ?? []);
    } catch {
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }, [api, statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTickets();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTickets]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Support Ticket Queue</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            Prioritized by Churn Risk & Sentiment — click any ticket to open the AI Copilot Workspace
          </p>
        </div>
        <Button
          onClick={() => void loadTickets()}
          variant="outline"
          className="border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700"
        >
          ↻ Refresh Queue
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-slate-800 border border-slate-700 rounded-xl p-4">
        <div className="flex flex-wrap gap-2">
          {[
            { key: "all", label: "All Tickets" },
            { key: "open", label: "Open" },
            { key: "in_progress", label: "In Progress" },
            { key: "resolved", label: "Resolved" },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                statusFilter === tab.key
                  ? "bg-blue-600 text-white"
                  : "bg-slate-700 text-slate-300 hover:bg-slate-600"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search subject, text, or customer email..."
          className="sm:w-72 bg-slate-900 border-slate-600 text-white placeholder:text-slate-500"
        />
      </div>

      {/* Ticket List */}
      {loading ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-12 text-center text-slate-400 text-sm">
          Loading tickets...
        </div>
      ) : tickets.length === 0 ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-12 text-center text-slate-400">
          <div className="text-4xl mb-2">🎫</div>
          <p className="text-sm font-medium text-white">No matching tickets found</p>
          <p className="text-xs text-slate-400 mt-1">
            Raise a sample ticket from the Customer Support page (/support) to test the AI Copilot.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <Link
              key={t.id}
              href={`/agent/tickets/${t.id}`}
              className="block bg-slate-800 hover:bg-slate-800/80 border border-slate-700 hover:border-blue-500 rounded-2xl p-5 transition-all"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-white text-base">
                      {t.subject || "Customer Support Request"}
                    </h3>
                    <span
                      className={`text-xs px-2 py-0.5 rounded capitalize font-medium ${
                        t.status === "resolved" || t.status === "closed"
                          ? "bg-emerald-900/60 text-emerald-300"
                          : t.status === "in_progress"
                          ? "bg-blue-900/60 text-blue-300"
                          : "bg-amber-900/60 text-amber-300"
                      }`}
                    >
                      {t.status.replace("_", " ")}
                    </span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded capitalize ${
                        t.sentimentLabel === "negative"
                          ? "bg-red-900/60 text-red-300"
                          : t.sentimentLabel === "positive"
                          ? "bg-emerald-900/60 text-emerald-300"
                          : "bg-slate-700 text-slate-300"
                      }`}
                    >
                      Sentiment: {t.sentimentLabel ?? "neutral"}
                    </span>
                  </div>

                  <p className="text-xs text-slate-400">
                    {t.customerName ? `${t.customerName} (${t.customerEmail})` : t.customerEmail ?? "Customer"} · Channel:{" "}
                    {t.channel} · {new Date(t.createdAt).toLocaleString()}
                  </p>

                  {t.aiSummary && (
                    <p className="text-xs text-slate-300 pt-1 line-clamp-2">
                      📝 {t.aiSummary}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Churn Risk</div>
                    <div
                      className={`text-sm font-bold ${
                        (t.churnRisk ?? 0) >= 0.55 ? "text-red-400" : "text-emerald-400"
                      }`}
                    >
                      {Math.round((t.churnRisk ?? 0) * 100)}%
                    </div>
                  </div>
                  {t.complexityScore && (
                    <div className="text-right border-l border-slate-700 pl-3">
                      <div className="text-xs text-slate-400">Complexity</div>
                      <div className="text-sm font-bold text-blue-400">{t.complexityScore}/10</div>
                    </div>
                  )}
                  <span className="bg-blue-600 text-white text-xs font-semibold px-3 py-2 rounded-lg">
                    Open AI →
                  </span>
                </div>
              </div>

              {t.tags && t.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {t.tags.map((tag) => (
                    <span key={tag} className="text-[11px] bg-slate-700 text-slate-300 px-2 py-0.5 rounded">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
