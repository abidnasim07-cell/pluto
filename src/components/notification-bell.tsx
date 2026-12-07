import { useNavigate } from "@tanstack/react-router";
import { Bell, BellRing, CheckCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  alertsSupported,
  enableAlerts,
  timeAgo,
  useNotificationLive,
  useNotifications,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";

/** Mount once per shell: keeps the list fresh and raises alerts while the app is open. */
export function NotificationLive() {
  useNotificationLive();
  return null;
}

function List({ onOpened, inSheet }: { onOpened: () => void; inSheet?: boolean }) {
  const { items, unreadCount, loading, markRead, markAllRead } = useNotifications();
  const navigate = useNavigate();
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">(
    alertsSupported() ? Notification.permission : "unsupported",
  );

  return (
    <div className="flex max-h-[70dvh] flex-col">
      <div
        className={cn(
          "flex items-center justify-between gap-2 border-b px-3 py-2",
          inSheet && "pr-14 pt-4",
        )}
      >
        <span className="text-sm font-semibold">Notifications</span>
        <button
          type="button"
          disabled={unreadCount === 0}
          onClick={markAllRead}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
        >
          <CheckCheck className="size-3.5" /> Mark all read
        </button>
      </div>
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
        {loading ? (
          <li className="p-4 text-center text-sm text-muted-foreground">Loading…</li>
        ) : items.length === 0 ? (
          <li className="p-6 text-center text-sm text-muted-foreground">
            Nothing yet. You will see approvals, rejections and payments here.
          </li>
        ) : (
          items.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => {
                  if (!n.read_at) markRead(n.id);
                  if (n.link) void navigate({ to: n.link as "/app" });
                  onOpened();
                }}
                className={cn(
                  "flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-muted active:bg-muted",
                  !n.read_at && "bg-accent/40",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    n.read_at ? "bg-transparent" : "bg-[#FDB813]",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">{n.title}</span>
                  {n.body && (
                    <span className="block text-[13px] text-muted-foreground">{n.body}</span>
                  )}
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {timeAgo(n.created_at)}
                  </span>
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
      {perm === "default" && (
        <button
          type="button"
          onClick={() =>
            void enableAlerts().then((p) => {
              setPerm(p);
              if (p === "granted") toast.success("Alerts are on while Pluto is open in a tab");
            })
          }
          className="flex items-center justify-center gap-1.5 border-t px-3 py-2.5 text-xs font-semibold text-primary hover:bg-muted"
        >
          <BellRing className="size-3.5" /> Turn on alerts for this device
        </button>
      )}
    </div>
  );
}

function BellButton({ count, className }: { count: number; className?: string }) {
  return (
    <span className={cn("relative grid size-9 place-items-center rounded-full", className)}>
      <Bell className="size-[19px]" />
      {count > 0 && (
        <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-[#E5484D] px-1 text-[10px] font-bold leading-4 text-white">
          {count > 9 ? "9+" : count}
        </span>
      )}
    </span>
  );
}

/** Desktop bell: opens a popover under the top bar. */
export function NotificationBell({ className }: { className?: string }) {
  const { unreadCount } = useNotifications();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : "Notifications"}
        className="rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BellButton count={unreadCount} {...(className ? { className } : {})} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0">
        <List onOpened={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** Phone bell: opens a sheet from the bottom. */
export function MobileNotificationBell() {
  const { unreadCount } = useNotifications();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : "Notifications"}
        onClick={() => setOpen(true)}
        className="rounded-full bg-card ring-1 ring-border active:scale-95"
      >
        <BellButton count={unreadCount} />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Notifications</SheetTitle>
            <SheetDescription>Recent updates on your claims and payments</SheetDescription>
          </SheetHeader>
          <List inSheet onOpened={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
