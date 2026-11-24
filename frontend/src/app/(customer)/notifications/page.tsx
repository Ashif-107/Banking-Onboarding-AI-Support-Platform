"use client";

import { useState } from "react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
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

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "notif-1",
    type: "kyc",
    title: "KYC Documents Received",
    body: "Your Aadhaar and PAN documents have been processed by our AI OCR scanner and are queued for final verification.",
    timestamp: "10 minutes ago",
    isRead: false,
    actionUrl: "/kyc",
  },
  {
    id: "notif-2",
    type: "security",
    title: "New Device Login Detected",
    body: "Your IncedoBank profile was accessed from Chrome on Windows. If this wasn't you, review your account security.",
    timestamp: "2 hours ago",
    isRead: false,
  },
  {
    id: "notif-3",
    type: "application",
    title: "Savings Account Welcome Kit",
    body: "Congratulations! Your digital savings account setup is complete. You have unlocked virtual debit card access.",
    timestamp: "1 day ago",
    isRead: true,
    actionUrl: "/dashboard",
  },
  {
    id: "notif-4",
    type: "offer",
    title: "Pre-Approved Credit Card Offer",
    body: "Based on your verified financial profile, you are eligible for an Incedo Platinum Credit Card with ₹1.5L limit.",
    timestamp: "2 days ago",
    isRead: true,
    actionUrl: "/apply",
  },
  {
    id: "notif-5",
    type: "security",
    title: "Security Level 2 Activated",
    body: "Your profile has reached Security Clearance Level 2 following initial identity verification.",
    timestamp: "3 days ago",
    isRead: true,
  },
];

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);
  const [filter, setFilter] = useState<string>("all");

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markAsRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
  };

  const markAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const deleteNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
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
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Top Header */}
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

      {/* Tabs Filter */}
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

      {/* Notifications List */}
      <div className="space-y-3">
        {filteredNotifications.length === 0 ? (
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
                {/* Icon */}
                <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-xl shrink-0">
                  {getTypeIcon(notif.type)}
                </div>

                {/* Content */}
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

                  {/* Actions */}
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
