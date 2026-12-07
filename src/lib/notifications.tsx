import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { db } from "@/lib/reimbursement";

export interface AppNotification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

const KEY = ["notifications"] as const;

export function useNotifications() {
  const { userId } = useAuth();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: [...KEY, userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await db
        .from("notifications")
        .select("id, title, body, link, read_at, created_at")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as AppNotification[];
    },
  });

  const markRead = useMutation({
    mutationFn: async (ids: string[]) => {
      if (ids.length === 0) return;
      const { error } = await db
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });

  const items = list.data ?? [];
  const unread = items.filter((n) => !n.read_at);
  return {
    items,
    unreadCount: unread.length,
    loading: list.isLoading,
    markRead: (id: string) => markRead.mutate([id]),
    markAllRead: () => markRead.mutate(unread.map((n) => n.id)),
  };
}

export function alertsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export async function enableAlerts(): Promise<NotificationPermission | "unsupported"> {
  if (!alertsSupported()) return "unsupported";
  return Notification.requestPermission();
}

/**
 * Listens for new notifications while the app is open. Shows a toast, and a system notification
 * when the tab is in the background and the person allowed alerts. (Alerts while the app is fully
 * closed would need a push service, which this does not use.)
 */
export function useNotificationLive() {
  const { userId } = useAuth();
  const qc = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const channel = db
      .channel(`notifications:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const n = payload.new as AppNotification;
          void qc.invalidateQueries({ queryKey: KEY });
          // claims and balances usually changed too
          void qc.invalidateQueries({ queryKey: ["claims"] });
          void qc.invalidateQueries({ queryKey: ["approvals"] });
          void qc.invalidateQueries({ queryKey: ["payments"] });
          if (typeof document !== "undefined" && document.hidden) {
            if (alertsSupported() && Notification.permission === "granted") {
              new Notification(n.title, { body: n.body ?? "", icon: "/icon-192.png", tag: n.id });
            }
          } else {
            toast(n.title, n.body ? { description: n.body } : {});
          }
        },
      )
      .subscribe();
    return () => {
      void db.removeChannel(channel);
    };
  }, [userId, qc]);
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 8
    ? `${d} d ago`
    : new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}
