// src/app/(customer)/support/page.tsx
// Customer Support Portal — Raise tickets & view AI-assisted banking agent replies

"use client";

import { useState, useEffect, useCallback } from "react";
import { useApiClient } from "@/hooks/useApiClient";
import { useSignalR } from "@/lib/websocket/useSignalR";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface CustomerTicketResponse {
  id: string;
  finalResponse: string;
  toneUsed?: string;
  sentAt: string;
}

interface CustomerTicket {
  id: string;
  subject: string;
  channel: string;
  status: string;
  rawText: string;
  sentimentLabel?: string;
  createdAt: string;
  resolvedAt?: string;
  responses: CustomerTicketResponse[];
}

export default function SupportPage() {
  const { api, getToken } = useApiClient();
  const [tickets, setTickets] = useState<CustomerTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [subject, setSubject] = useState("");
  const [channel, setChannel] = useState("web");
  const [rawText, setRawText] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadMyTickets = useCallback(async () => {
    try {
      const res = await api.tickets.getMine();
      if (Array.isArray(res.data)) {
        setTickets(res.data);
      }
    } catch {
      // Backend unreachable or user not synced yet
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadMyTickets();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadMyTickets]);

  useSignalR(getToken, {
    onNotification: () => {
      void loadMyTickets();
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !rawText.trim()) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      await api.tickets.create({
        subject: subject.trim(),
        rawText: rawText.trim(),
        channel,
      });
      setSubject("");
      setRawText("");
      setFeedback({
        type: "success",
        text: "Support ticket submitted! Our AI-assisted banking team has received it.",
      });
      await loadMyTickets();
    } catch {
      setFeedback({
        type: "error",
        text: "Could not submit ticket right now. Please verify the backend API is running.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Customer Support</h1>
        <p className="text-sm text-gray-500 mt-1">
          Raise a support issue for KYC, cards, loans, or account queries and track specialist responses.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-900"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Raise Ticket Form */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-bold">Raise a Support Ticket</CardTitle>
          <CardDescription>
            Describe your concern in detail—our AI Cockpit prioritizes urgent issues automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="subject" className="text-xs text-gray-700">Subject *</Label>
                <Input
                  id="subject"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g., Delayed KYC verification or unexpected card fee"
                  className="bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="channel" className="text-xs text-gray-700">Preferred Channel</Label>
                <select
                  id="channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-white px-3 py-1 text-sm shadow-sm"
                >
                  <option value="web">Web Portal</option>
                  <option value="chat">Live Chat</option>
                  <option value="email">Email</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rawText" className="text-xs text-gray-700">Issue Details *</Label>
              <Textarea
                id="rawText"
                required
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Explain what happened, any application ID or transaction reference..."
                className="bg-white"
              />
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer"
            >
              {submitting ? "Submitting Ticket..." : "Submit Support Ticket →"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Ticket History */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-bold">Your Support Tickets ({tickets.length})</CardTitle>
          <CardDescription>Live responses from IncedoBank support agents</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-gray-500 py-8 text-center">Loading your tickets...</p>
          ) : tickets.length === 0 ? (
            <div className="text-center py-10 text-gray-400">
              <div className="text-4xl mb-2">💬</div>
              <p className="text-sm">No support tickets raised yet.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {tickets.map((t) => (
                <div key={t.id} className="border border-gray-200 rounded-xl p-4 bg-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-gray-900 text-sm">{t.subject || "Support Request"}</h3>
                      <p className="text-xs text-gray-400">
                        {new Date(t.createdAt).toLocaleString()} · Channel: {t.channel}
                      </p>
                    </div>
                    <Badge
                      className={`capitalize text-xs ${
                        t.status === "resolved" || t.status === "closed"
                          ? "bg-emerald-600 text-white"
                          : t.status === "in_progress"
                          ? "bg-blue-600 text-white"
                          : "bg-amber-600 text-white"
                      }`}
                    >
                      {t.status.replace("_", " ")}
                    </Badge>
                  </div>

                  <p className="text-xs text-gray-700 bg-gray-50 p-3 rounded-lg border border-gray-100">
                    {t.rawText}
                  </p>

                  {t.responses?.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-gray-100">
                      <p className="text-xs font-bold text-gray-700">Agent Responses:</p>
                      {t.responses.map((r) => (
                        <div key={r.id} className="bg-blue-50 border border-blue-200 p-3 rounded-lg text-xs text-gray-800">
                          <div className="flex items-center justify-between mb-1 text-[11px] text-blue-700 font-semibold">
                            <span>IncBank Specialist</span>
                            <span>{new Date(r.sentAt).toLocaleString()}</span>
                          </div>
                          <p className="whitespace-pre-line">{r.finalResponse}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
