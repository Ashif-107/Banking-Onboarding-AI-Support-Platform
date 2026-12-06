// src/app/(customer)/dashboard/page.tsx
"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useApiClient } from "@/hooks/useApiClient";
import { useSignalR } from "@/lib/websocket/useSignalR";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface WorkflowStage {
  stageName: string;
  stageOrder: number;
  status: string;
  completedAt?: string;
}

interface ApplicationItem {
  id: string;
  productName: string;
  productCode: string;
  status: string;
  currentStage?: string;
  slaDeadline?: string;
  aiEligibilityScore?: number;
  rejectionReason?: string;
  submittedAt?: string;
  createdAt: string;
  workflowStages: WorkflowStage[];
}

export default function DashboardPage() {
  const { api, getToken } = useApiClient();
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [kycStatus, setKycStatus] = useState<string>("not_started");
  const [securityLevel, setSecurityLevel] = useState<number>(1);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [liveBanner, setLiveBanner] = useState<{ title: string; body: string } | null>(null);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadDashboard = useCallback(async () => {
    try {
      const [appsRes, kycRes, notifsRes] = await Promise.allSettled([
        api.applications.getAll(),
        api.kyc.getStatus(),
        api.notifications.getAll(),
      ]);

      if (appsRes.status === "fulfilled" && Array.isArray(appsRes.value.data)) {
        setApplications(appsRes.value.data);
      }
      if (kycRes.status === "fulfilled") {
        setKycStatus(kycRes.value.data.kycStatus ?? "not_started");
        setSecurityLevel(kycRes.value.data.securityLevel ?? 1);
      }
      if (notifsRes.status === "fulfilled" && Array.isArray(notifsRes.value.data)) {
        const unread = notifsRes.value.data.filter((n: { isRead: boolean }) => !n.isRead).length;
        setUnreadCount(unread);
      }
      setNowMs(Date.now());
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDashboard();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadDashboard]);

  // Real-time SignalR push updates
  const { state: wsState } = useSignalR(getToken, {
    onApplicationUpdate: () => {
      loadDashboard();
    },
    onNotification: (notif) => {
      setLiveBanner({ title: notif.title, body: notif.body });
      loadDashboard();
    },
  });

  const handleSimulateDecision = async (appId: string, approved: boolean) => {
    setBusyAppId(appId);
    try {
      await api.applications.decide(
        appId,
        approved,
        approved ? undefined : "Monthly income verification needs an updated 3-month payslip."
      );
      await loadDashboard();
    } finally {
      setBusyAppId(null);
    }
  };

  const handleDownloadCertificate = async (app: ApplicationItem) => {
    try {
      const res = await api.applications.downloadCertificate(app.id);
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `IncedoBank_${app.productCode}_${app.status}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert("Unable to download PDF report right now.");
    }
  };

  const formatSlaRemaining = (deadline?: string) => {
    if (!deadline) return "—";
    const diffHours = Math.max(0, Math.round((new Date(deadline).getTime() - nowMs) / 3600000));
    return diffHours > 24 ? `${Math.round(diffHours / 24)}d left` : `${diffHours}h left`;
  };

  return (
    <div className="max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Your Dashboard</h1>
          <p className="text-gray-500 text-sm mt-1">
            Track your applications, KYC status, and live updates
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span
            className={`w-2 h-2 rounded-full ${
              wsState === "connected" ? "bg-emerald-500 animate-pulse" : "bg-gray-300"
            }`}
          />
          {wsState === "connected" ? "Live Updates Active" : "Standard Sync"}
        </div>
      </div>

      {/* Live SignalR Push Banner */}
      {liveBanner && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6 flex items-center justify-between">
          <div>
            <p className="font-semibold text-blue-900 text-sm">🔔 {liveBanner.title}</p>
            <p className="text-blue-700 text-xs mt-0.5">{liveBanner.body}</p>
          </div>
          <button
            onClick={() => setLiveBanner(null)}
            className="text-xs text-blue-700 font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KYC Status Banner */}
      {kycStatus === "not_started" || kycStatus === "pending" ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl">🪪</span>
            <div>
              <p className="font-semibold text-amber-900 text-sm">Complete your KYC</p>
              <p className="text-amber-700 text-xs">
                Upload Aadhaar, PAN & take a live selfie to unlock all banking products
              </p>
            </div>
          </div>
          <Link
            href="/kyc"
            className="bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-700 transition-colors"
          >
            Complete KYC
          </Link>
        </div>
      ) : (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl">✅</span>
            <div>
              <p className="font-semibold text-emerald-900 text-sm capitalize">
                KYC Status: {kycStatus.replace("_", " ")}
              </p>
              <p className="text-emerald-700 text-xs">
                Your identity documents are verified and ready for product applications.
              </p>
            </div>
          </div>
          <Link
            href="/apply"
            className="bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-800 transition-colors"
          >
            Apply Now
          </Link>
        </div>
      )}

      {/* Stats Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        {[
          { label: "Applications", value: String(applications.length), icon: "📋", href: "/apply" },
          { label: "Unread Notifications", value: String(unreadCount), icon: "🔔", href: "/notifications" },
          { label: "Security Clearance", value: `Level ${securityLevel} / 3`, icon: "🔒", href: "/profile" },
        ].map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="bg-white rounded-xl border border-gray-200 p-5 flex items-center gap-4 hover:border-blue-300 hover:shadow-sm transition-all"
          >
            <div className="text-3xl">{stat.icon}</div>
            <div>
              <p className="text-2xl font-bold text-gray-900">{stat.value}</p>
              <p className="text-xs text-gray-500">{stat.label}</p>
            </div>
          </Link>
        ))}
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <h2 className="font-semibold text-gray-900 mb-4">Quick Actions</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {[
            { href: "/apply/savings-account", label: "Open Savings Account", icon: "🏦" },
            { href: "/apply/credit-card", label: "Apply for Credit Card", icon: "💳" },
            { href: "/apply/personal-loan", label: "Personal Loan", icon: "💰" },
            { href: "/apply/fixed-deposit", label: "Open Fixed Deposit", icon: "📈" },
            { href: "/apply/home-loan", label: "Home Loan", icon: "🏠" },
            { href: "/kyc", label: "Upload KYC Docs", icon: "📄" },
          ].map((action) => (
            <Link
              key={action.href}
              href={action.href}
              className="flex items-center gap-2 p-3 border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 transition-all"
            >
              <span>{action.icon}</span>
              {action.label}
            </Link>
          ))}
        </div>
      </div>

      {/* Applications & Visual Journey Map */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-gray-900">Your Applications & Journey Tracker</h2>
          <Link href="/apply" className="text-xs text-blue-600 font-semibold hover:underline">
            + New Application
          </Link>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-gray-400">Loading applications...</div>
        ) : applications.length === 0 ? (
          <div className="text-center py-12 text-gray-400">
            <div className="text-5xl mb-3">📋</div>
            <p className="text-sm">No applications yet.</p>
            <Link href="/apply" className="text-blue-600 text-sm hover:underline mt-2 inline-block">
              Browse products to get started →
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            {applications.map((app) => (
              <div key={app.id} className="border border-gray-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-gray-900">{app.productName}</h3>
                      <Badge
                        className={`capitalize text-xs ${
                          app.status === "approved"
                            ? "bg-emerald-600 text-white"
                            : app.status === "rejected"
                            ? "bg-red-600 text-white"
                            : "bg-blue-600 text-white"
                        }`}
                      >
                        {app.status}
                      </Badge>
                      {app.aiEligibilityScore !== undefined && app.aiEligibilityScore !== null && (
                        <Badge variant="outline" className="text-xs border-indigo-200 text-indigo-700 bg-indigo-50">
                          AI Score: {app.aiEligibilityScore}/100
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      Stage: {app.currentStage ?? "Submitted"} · SLA: {formatSlaRemaining(app.slaDeadline)}
                    </p>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {app.status === "submitted" && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyAppId === app.id}
                          onClick={() => handleSimulateDecision(app.id, true)}
                          className="text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                        >
                          ✓ Simulate Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyAppId === app.id}
                          onClick={() => handleSimulateDecision(app.id, false)}
                          className="text-xs border-red-300 text-red-700 hover:bg-red-50"
                        >
                          ✗ Simulate Reject
                        </Button>
                      </>
                    )}
                    {(app.status === "approved" || app.status === "rejected") && (
                      <Button
                        size="sm"
                        onClick={() => handleDownloadCertificate(app)}
                        className="text-xs bg-blue-700 hover:bg-blue-800 text-white"
                      >
                        📄 Download {app.status === "approved" ? "Certificate" : "Rejection Report"}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Visual Journey Map */}
                {app.workflowStages?.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 pt-2">
                    {app.workflowStages.map((stage) => {
                      const done = stage.status === "completed";
                      const active = stage.status === "in_progress";
                      const rejected = stage.status === "rejected";
                      return (
                        <div
                          key={stage.stageName}
                          className={`rounded-lg border p-2.5 text-xs ${
                            done
                              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                              : rejected
                              ? "bg-red-50 border-red-200 text-red-800"
                              : active
                              ? "bg-blue-50 border-blue-300 text-blue-800 font-semibold"
                              : "bg-gray-50 border-gray-200 text-gray-500"
                          }`}
                        >
                          <div>
                            {done ? "✓ " : rejected ? "✗ " : active ? "⏳ " : "○ "}
                            {stage.stageName}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {app.rejectionReason && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                    Rejection Reason: {app.rejectionReason}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
