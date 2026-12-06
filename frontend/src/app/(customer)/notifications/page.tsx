"use client";

import { useState, useEffect, useCallback } from "react";
import { useApiClient } from "@/hooks/useApiClient";
import { useSignalR } from "@/lib/websocket/useSignalR";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface NotificationItem {
  id: string;
  type: "application" | "kyc" | "security" | "offer";
  title: string;
  body: string;
  timestamp: string;
  isRead: boolean;
  actionUrl?: string;
}

const FALLBACK_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "notif-1",
    type: "kyc",
    title: "Complete Your KYC Verification",
    body: "Upload your Aadhaar, PAN, and live selfie on the KYC page to unlock instant product applications.",
    timestamp: "Just now",
    isRead: false,
    actionUrl: "/kyc",
  },
  {
    id: "notif-2",
    type: "offer",
    title: "Pre-Screener Ready for 6 Banking Products",
    body: "Check your eligibility score in seconds with zero credit bureau impact.",
    timestamp: "Today",
    isRead: false,
    actionUrl: "/apply",
  },
];

export default function NotificationsPage() {
  const { api, getToken } = useApiClient();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await api.notifications.getAll();
      if (Array.isArray(res.data) && res.data.length > 0) {
        setNotifications(
          res.data.map((n: { id: string; type: string; title: string; body: string; isRead: boolean; createdAt: string }) => ({
            id: n.id,
            type: (n.type as NotificationItem["type"]) || "application",
            title: n.title,
            body: n.body,
            isRead: n.isRead,
            timestamp: new Date(n.createdAt).toLocaleString(),
            actionUrl: n.type === "kyc" ? "/kyc" : "/dashboard",
          }))
        );
      } else {
        setNotifications(FALLBACK_NOTIFICATIONS);
      }
    } catch {
      setNotifications(FALLBACK_NOTIFICATIONS);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadNotifications();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadNotifications]);

  useSignalR(getToken, {
    onNotification: () => {
      loadNotifications();
    },
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markAsRead = async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    if (!id.startsWith("notif-")) {
      try {
        await api.notifications.markRead(id);
      } catch {
        // ignore offline
      }
    }
  };

  const markAllAsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await api.notifications.markAllRead();
    } catch {
      // ignore offline
    }
  };

  const deleteNotification = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (!id.startsWith("notif-")) {
      try {
        await api.notifications.delete(id);
      } catch {
        // ignore offline
      }
    }
  };

  const filteredNotifications = notifications.filter((item) => {
    if (filter === "unread") return !item.isRead;
    if (filter === "application") return item.type === "application" || item.type === "kyc";
    if (filter === "security") return item.type === "security";
    return true;
  });

  const getTypeIcon = (type: NotificationItem["type"]) => {
    switch (type) {
      case "application":
        return "📋";
      case "kyc":
        return "🪪";
      case "security":
        return "🔒";
      case "offer":
        return "🎁";
      default:
        return "🔔";
    }
  };

  const getTypeBadge = (type: NotificationItem["type"]) => {
    switch (type) {
      case "application":
        return <Badge variant="outline" className="text-blue-700 bg-blue-50 border-blue-200">Application</Badge>;
      case "kyc":
        return <Badge variant="outline" className="text-purple-700 bg-purple-50 border-purple-200">KYC Status</Badge>;
      case "security":
        return <Badge variant="outline" className="text-amber-700 bg-amber-50 border-amber-200">Security</Badge>;
      case "offer":
        return <Badge variant="outline" className="text-emerald-700 bg-emerald-50 border-emerald-200">Product Offer</Badge>;
      default:
        return <Badge variant="outline">Update</Badge>;
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">Notifications</h1>
            {unreadCount > 0 && (
              <Badge className="bg-blue-600 text-white hover:bg-blue-700 font-semibold text-xs px-2.5 py-0.5">
                {unreadCount} new
              </Badge>
            )}
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Real-time updates regarding your applications, document verifications, and account alerts.
          </p>
        </div>

        {unreadCount > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={markAllAsRead}
            className="text-xs text-blue-700 border-blue-200 hover:bg-blue-50"
          >
            ✓ Mark all as read
          </Button>
        )}
      </div>

      <div className="flex items-center justify-between border-b border-gray-200 pb-2">
        <Tabs value={filter} onValueChange={setFilter} className="w-full">
          <TabsList className="bg-gray-100 p-1">
            <TabsTrigger value="all" className="text-xs">
              All ({notifications.length})
            </TabsTrigger>
            <TabsTrigger value="unread" className="text-xs">
              Unread ({unreadCount})
            </TabsTrigger>
            <TabsTrigger value="application" className="text-xs">
              Applications
            </TabsTrigger>
            <TabsTrigger value="security" className="text-xs">
              Security
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="space-y-3">
        {loading ? (
          <Card className="border-gray-200 shadow-sm p-12 text-center text-sm text-gray-400">
            Loading notifications...
          </Card>
        ) : filteredNotifications.length === 0 ? (
          <Card className="border-gray-200 shadow-sm p-12 text-center">
            <div className="text-4xl mb-3">🔔</div>
            <h3 className="text-base font-semibold text-gray-900">No notifications found</h3>
            <p className="text-xs text-gray-500 mt-1">
              You are all caught up! New alerts will appear here in real-time.
            </p>
          </Card>
        ) : (
          filteredNotifications.map((notif) => (
            <Card
              key={notif.id}
              onClick={() => markAsRead(notif.id)}
              className={`border transition-all cursor-pointer hover:shadow-sm ${
                !notif.isRead
                  ? "border-blue-300 bg-blue-50/30"
                  : "border-gray-200 bg-white"
              }`}
            >
              <CardContent className="p-4 sm:p-5 flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-xl shrink-0">
                  {getTypeIcon(notif.type)}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className={`text-sm ${!notif.isRead ? "font-bold text-gray-900" : "font-semibold text-gray-800"}`}>
                        {notif.title}
                      </h4>
                      {getTypeBadge(notif.type)}
                      {!notif.isRead && (
                        <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />
                      )}
                    </div>
                    <span className="text-xs text-gray-400 whitespace-nowrap">
                      {notif.timestamp}
                    </span>
                  </div>

                  <p className="text-xs text-gray-600 leading-relaxed mt-1">
                    {notif.body}
                  </p>

                  <div className="flex items-center justify-between mt-3 pt-2 border-t border-gray-100">
                    <div>
                      {notif.actionUrl && (
                        <a
                          href={notif.actionUrl}
                          className="text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          View Details →
                        </a>
                      )}
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteNotification(notif.id);
                      }}
                      className="text-xs text-gray-400 hover:text-red-600 transition-colors"
                      title="Dismiss notification"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
