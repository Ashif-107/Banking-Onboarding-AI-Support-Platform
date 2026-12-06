// src/lib/websocket/useSignalR.ts
// Real-time SignalR hook for live application status updates

"use client";

import { useEffect, useRef, useState } from "react";
import * as signalR from "@microsoft/signalr";
import { API_URL } from "@/lib/api/client";

const HUB_URL = `${API_URL}/hubs/notifications`;

type ConnectionState = "disconnected" | "connecting" | "connected" | "error";

interface UseSignalROptions {
  onApplicationUpdate?: (data: { applicationId: string; status: string; stage: string }) => void;
  onNotification?: (data: { title: string; body: string; type: string }) => void;
  onTicketUpdate?: (data: { ticketId: string; status: string }) => void;
}

export function useSignalR(
  getToken: (() => Promise<string | null>) | null,
  options: UseSignalROptions = {}
) {
  const connectionRef = useRef<signalR.HubConnection | null>(null);
  const optionsRef = useRef(options);
  const [state, setState] = useState<ConnectionState>("disconnected");

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    if (!getToken) return;
    let active = true;

    const connection = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL, {
        accessTokenFactory: async () => (await getToken()) ?? "",
        transport: signalR.HttpTransportType.WebSockets,
      })
      .withAutomaticReconnect([0, 2000, 10000, 30000])
      .configureLogging(signalR.LogLevel.Warning)
      .build();

    connection.on("ApplicationStatusChanged", (data) => optionsRef.current.onApplicationUpdate?.(data));
    connection.on("NewNotification", (data) => optionsRef.current.onNotification?.(data));
    connection.on("TicketUpdated", (data) => optionsRef.current.onTicketUpdate?.(data));

    connection.onreconnecting(() => active && setState("connecting"));
    connection.onreconnected(() => active && setState("connected"));
    connection.onclose(() => active && setState("disconnected"));

    const startAsync = async () => {
      if (!active) return;
      setState("connecting");
      try {
        await connection.start();
        if (!active) {
          await connection.stop();
          return;
        }
        connectionRef.current = connection;
        setState("connected");
      } catch {
        if (active) setState("error");
      }
    };

    const timer = setTimeout(() => {
      void startAsync();
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
      connectionRef.current = null;
      void connection.stop();
    };
  }, [getToken]);

  return { state };
}
