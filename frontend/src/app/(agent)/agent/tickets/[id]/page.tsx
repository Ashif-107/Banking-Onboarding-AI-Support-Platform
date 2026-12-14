// src/app/(agent)/agent/tickets/[id]/page.tsx
// AI Ticket Workspace — Summarization, Sentiment/Emotions, 3-Tone RAG Drafts, and One-Click NBA

"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from "recharts";
import { useApiClient } from "@/hooks/useApiClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface TicketResponseItem {
  id: string;
  agentId: string;
  aiDraft?: string;
  finalResponse: string;
  toneUsed?: string;
  wasEdited: boolean;
  sentAt: string;
}

interface NbaLogItem {
  id: string;
  actionType: string;
  predictionScore?: number;
  outcome?: string;
  createdAt: string;
}

interface TicketDetail {
  id: string;
  subject?: string;
  channel: string;
  status: string;
  rawText: string;
  aiSummary?: string;
  tags?: string[];
  sentimentLabel?: string;
  sentimentScore?: number;
  churnRisk?: number;
  complexityScore?: number;
  emotionBreakdown?: Record<string, number>;
  createdAt: string;
  resolvedAt?: string;
  customer?: {
    id: string;
    email: string;
    phone?: string;
    securityLevel: number;
    fullName?: string;
    occupation?: string;
    kycStatus: string;
  };
  responses: TicketResponseItem[];
  nbaLogs: NbaLogItem[];
}

interface SuggestedDrafts {
  formalDraft: string;
  empatheticDraft: string;
  conciseDraft: string;
  policyCitations?: Array<{ documentName: string; section?: string }>;
}

interface NBAAction {
  actionType: string;
  title: string;
  description: string;
  predictionScore: number;
  canExecuteOneClick: boolean;
  actionData?: Record<string, unknown>;
}

type ToneKey = "formal" | "empathetic" | "concise";

export default function AgentTicketWorkspacePage() {
  const params = useParams<{ id: string }>();
  const ticketId = params?.id ?? "";
  const { api } = useApiClient();

  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [nbaActions, setNbaActions] = useState<NBAAction[]>([]);
  const [drafts, setDrafts] = useState<SuggestedDrafts | null>(null);
  const [selectedTone, setSelectedTone] = useState<ToneKey>("empathetic");
  const [replyText, setReplyText] = useState("");

  const [loading, setLoading] = useState(true);
  const [summarizing, setSummarizing] = useState(false);
  const [generatingDrafts, setGeneratingDrafts] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [executingNba, setExecutingNba] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!ticketId) return;
    try {
      const [ticketRes, nbaRes] = await Promise.all([
        api.tickets.getById(ticketId),
        api.tickets.getNBA(ticketId),
      ]);
      setTicket(ticketRes.data);
      setNbaActions(nbaRes.data?.actions ?? []);
    } catch {
      setTicket(null);
    } finally {
      setLoading(false);
    }
  }, [api, ticketId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadWorkspace();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadWorkspace]);

  const handleSummarize = async () => {
    setSummarizing(true);
    setBanner(null);
    try {
      await api.tickets.summarize(ticketId);
      await loadWorkspace();
      setBanner("AI summary, complexity score, and tags updated.");
    } finally {
      setSummarizing(false);
    }
  };

  const handleGenerateDrafts = async () => {
    setGeneratingDrafts(true);
    setBanner(null);
    try {
      const res = await api.tickets.getSuggestedResponses(ticketId);
      const data = res.data as SuggestedDrafts;
      setDrafts(data);
      const initial =
        selectedTone === "formal"
          ? data.formalDraft
          : selectedTone === "concise"
          ? data.conciseDraft
          : data.empatheticDraft;
      setReplyText(initial);
    } finally {
      setGeneratingDrafts(false);
    }
  };

  const handleSelectTone = (tone: ToneKey) => {
    setSelectedTone(tone);
    if (!drafts) return;
    setReplyText(
      tone === "formal"
        ? drafts.formalDraft
        : tone === "concise"
        ? drafts.conciseDraft
        : drafts.empatheticDraft
    );
  };

  const handleSendReply = async () => {
    if (!replyText.trim()) return;
    setSendingReply(true);
    setBanner(null);
    try {
      const aiDraft =
        drafts === null
          ? undefined
          : selectedTone === "formal"
          ? drafts.formalDraft
          : selectedTone === "concise"
          ? drafts.conciseDraft
          : drafts.empatheticDraft;

      await api.tickets.sendResponse(ticketId, {
        finalResponse: replyText.trim(),
        tone: selectedTone,
        aiDraft,
      });
      setReplyText("");
      await loadWorkspace();
      setBanner("Response sent and customer notified in real time.");
    } finally {
      setSendingReply(false);
    }
  };

  const handleUpdateStatus = async (status: string) => {
    await api.tickets.updateStatus(ticketId, status);
    await loadWorkspace();
    setBanner(`Ticket marked as ${status}.`);
  };

  const handleExecuteNBA = async (action: NBAAction) => {
    setExecutingNba(action.actionType);
    setBanner(null);
    try {
      await api.tickets.logNBAAction(ticketId, {
        actionType: action.actionType,
        actionData: action.actionData,
        predictionScore: action.predictionScore,
      });
      await loadWorkspace();
      setBanner(`Executed Next-Best Action: ${action.title}`);
    } finally {
      setExecutingNba(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-16 text-center text-slate-400 text-sm">
        Loading AI Ticket Workspace...
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="max-w-3xl mx-auto py-16 text-center text-slate-300 space-y-4">
        <p className="text-lg font-bold">Ticket not found</p>
        <Link href="/agent/tickets" className="text-blue-400 text-sm hover:underline">
          ← Back to Ticket Queue
        </Link>
      </div>
    );
  }

  const emotionData = [
    { name: "Anger", value: Math.round((ticket.emotionBreakdown?.anger ?? 0) * 100), color: "#ef4444" },
    { name: "Fear", value: Math.round((ticket.emotionBreakdown?.fear ?? 0) * 100), color: "#f59e0b" },
    { name: "Sadness", value: Math.round((ticket.emotionBreakdown?.sadness ?? 0) * 100), color: "#6366f1" },
    { name: "Joy", value: Math.round((ticket.emotionBreakdown?.joy ?? 0) * 100), color: "#10b981" },
    { name: "Neutral", value: Math.round((ticket.emotionBreakdown?.neutral ?? 0) * 100), color: "#64748b" },
  ];

  const churnPct = Math.round((ticket.churnRisk ?? 0) * 100);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/agent/tickets" className="text-xs text-blue-400 hover:underline">
            ← Back to Ticket Queue
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-white">{ticket.subject || "Customer Support Ticket"}</h1>
            <span className="text-xs bg-slate-700 text-slate-200 px-2.5 py-0.5 rounded capitalize">
              {ticket.status.replace("_", " ")}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Channel: {ticket.channel} · Opened: {new Date(ticket.createdAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {ticket.status !== "resolved" && (
            <Button
              onClick={() => void handleUpdateStatus("resolved")}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs cursor-pointer"
            >
              ✓ Mark Resolved
            </Button>
          )}
          {ticket.status === "resolved" && (
            <Button
              onClick={() => void handleUpdateStatus("open")}
              variant="outline"
              className="border-slate-600 text-slate-200 bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
            >
              Reopen Ticket
            </Button>
          )}
        </div>
      </div>

      {banner && (
        <div className="bg-emerald-900/40 border border-emerald-600/60 text-emerald-200 text-xs px-4 py-3 rounded-xl">
          ✓ {banner}
        </div>
      )}

      {/* Main 2-column Workspace */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Customer Message, AI Summary, 3-Tone Drafts & Thread */}
        <div className="lg:col-span-2 space-y-5">
          {/* Customer Issue */}
          <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-white text-sm">💬 Customer Message</h2>
              {ticket.customer && (
                <span className="text-xs text-slate-400">
                  {ticket.customer.fullName || ticket.customer.email} · Level {ticket.customer.securityLevel} · KYC:{" "}
                  <strong className="text-slate-200">{ticket.customer.kycStatus}</strong>
                </span>
              )}
            </div>
            <p className="text-sm text-slate-200 bg-slate-900/70 border border-slate-700 rounded-xl p-4 leading-relaxed whitespace-pre-line">
              {ticket.rawText}
            </p>
          </div>

          {/* AI Summarization Card */}
          <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-white text-sm">📝 AI Ticket Summary</h2>
              <Button
                size="sm"
                onClick={() => void handleSummarize()}
                disabled={summarizing}
                className="bg-blue-600 hover:bg-blue-700 text-white text-xs cursor-pointer"
              >
                {summarizing ? "Summarizing..." : ticket.aiSummary ? "↻ Re-Summarize" : "✨ Summarize with Groq"}
              </Button>
            </div>

            {ticket.aiSummary ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-200 bg-blue-950/40 border border-blue-800/50 rounded-xl p-3.5">
                  {ticket.aiSummary}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {ticket.complexityScore && (
                    <span className="text-xs bg-indigo-900/60 text-indigo-200 px-2.5 py-1 rounded-lg font-medium">
                      Complexity: {ticket.complexityScore}/10
                    </span>
                  )}
                  {ticket.tags?.map((tag) => (
                    <span key={tag} className="text-xs bg-slate-700 text-slate-300 px-2 py-0.5 rounded">
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Click &ldquo;Summarize with Groq&rdquo; to extract a concise summary, urgency, tags, and complexity rating.
              </p>
            )}
          </div>

          {/* AI Suggested Responses (3 Tones + RAG) */}
          <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-white text-sm">✍️ AI Suggested Response (Policy-Grounded)</h2>
                <p className="text-xs text-slate-400">
                  Generates 3 tone variants grounded in internal banking policy documents
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => void handleGenerateDrafts()}
                disabled={generatingDrafts}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs cursor-pointer"
              >
                {generatingDrafts ? "Drafting..." : drafts ? "↻ Regenerate 3 Drafts" : "✨ Generate 3-Tone Drafts"}
              </Button>
            </div>

            {drafts && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: "empathetic", label: "💛 Empathetic" },
                      { key: "formal", label: "🏛️ Formal" },
                      { key: "concise", label: "⚡ Concise" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.key}
                      onClick={() => handleSelectTone(t.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        selectedTone === t.key
                          ? "bg-blue-600 text-white"
                          : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {drafts.policyCitations && drafts.policyCitations.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-300">
                    <span className="font-semibold">Policy Grounded:</span>
                    {drafts.policyCitations.map((c, idx) => (
                      <span key={idx} className="bg-emerald-900/40 border border-emerald-700/50 px-2 py-0.5 rounded">
                        {c.documentName} · {c.section}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <Textarea
              rows={5}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Generate an AI draft above or write a custom reply to the customer..."
              className="bg-slate-900 border-slate-600 text-white placeholder:text-slate-500 text-sm"
            />

            <div className="flex justify-end">
              <Button
                onClick={() => void handleSendReply()}
                disabled={sendingReply || !replyText.trim()}
                className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                {sendingReply ? "Sending..." : "Send Response to Customer →"}
              </Button>
            </div>
          </div>

          {/* Sent Responses Thread */}
          {ticket.responses.length > 0 && (
            <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-3">
              <h2 className="font-semibold text-white text-sm">📨 Conversation History ({ticket.responses.length})</h2>
              <div className="space-y-3">
                {ticket.responses.map((r) => (
                  <div key={r.id} className="bg-slate-900/70 border border-slate-700 rounded-xl p-3.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="font-semibold text-blue-300">
                        Agent Reply {r.toneUsed ? `(${r.toneUsed})` : ""} {r.wasEdited ? "· Edited" : "· AI Accepted"}
                      </span>
                      <span>{new Date(r.sentAt).toLocaleString()}</span>
                    </div>
                    <p className="text-slate-200 whitespace-pre-line">{r.finalResponse}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Sentiment/Emotions + Next-Best Actions */}
        <div className="space-y-5">
          {/* Sentiment & Churn Risk */}
          <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-white text-sm">😤 Sentiment & Churn Risk</h2>
              <span
                className={`text-xs px-2 py-0.5 rounded capitalize font-semibold ${
                  ticket.sentimentLabel === "negative"
                    ? "bg-red-900/60 text-red-300"
                    : ticket.sentimentLabel === "positive"
                    ? "bg-emerald-900/60 text-emerald-300"
                    : "bg-slate-700 text-slate-300"
                }`}
              >
                {ticket.sentimentLabel ?? "neutral"}
              </span>
            </div>

            <div className="bg-slate-900/80 rounded-xl p-3.5 border border-slate-700">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-slate-400">Predicted Churn Risk</span>
                <span className={`font-bold ${churnPct >= 55 ? "text-red-400" : "text-emerald-400"}`}>
                  {churnPct}%
                </span>
              </div>
              <div className="w-full bg-slate-700 rounded-full h-2">
                <div
                  className={`h-2 rounded-full ${churnPct >= 55 ? "bg-red-500" : "bg-emerald-500"}`}
                  style={{ width: `${churnPct}%` }}
                />
              </div>
            </div>

            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={emotionData} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <XAxis type="number" domain={[0, 100]} hide />
                  <YAxis type="category" dataKey="name" tick={{ fill: "#cbd5e1", fontSize: 11 }} width={58} />
                  <Tooltip
                    contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: 12 }}
                    formatter={(val) => [`${String(val ?? 0)}%`, "Score"]}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {emotionData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Next-Best Actions (NBA) */}
          <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 space-y-3">
            <div>
              <h2 className="font-semibold text-white text-sm">🎯 Next-Best Actions (NBA)</h2>
              <p className="text-xs text-slate-400">Ranked recommendations with 1-click execution</p>
            </div>

            {nbaActions.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">
                No urgent retention or escalation actions triggered for this ticket.
              </p>
            ) : (
              <div className="space-y-3">
                {nbaActions.map((action) => (
                  <div
                    key={action.actionType}
                    className="bg-slate-900/70 border border-slate-700 rounded-xl p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-white">{action.title}</p>
                      <span className="text-[11px] bg-blue-900/60 text-blue-300 px-2 py-0.5 rounded shrink-0">
                        {Math.round(action.predictionScore * 100)}% match
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{action.description}</p>
                    <Button
                      size="sm"
                      disabled={executingNba === action.actionType}
                      onClick={() => void handleExecuteNBA(action)}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs cursor-pointer"
                    >
                      {executingNba === action.actionType ? "Executing..." : "⚡ Execute One-Click Action"}
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {ticket.nbaLogs.length > 0 && (
              <div className="pt-3 border-t border-slate-700 space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Executed Log</p>
                {ticket.nbaLogs.map((log) => (
                  <div key={log.id} className="text-xs text-emerald-300 flex items-center justify-between">
                    <span>✓ {log.actionType.replace("_", " ")}</span>
                    <span className="text-slate-500">{new Date(log.createdAt).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
