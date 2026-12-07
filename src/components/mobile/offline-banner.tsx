import { CloudOff, RefreshCw } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { retryQueue, useOnline, useQueuedCount } from "@/lib/expense-queue";

/** Thin strip under the status bar: tells people when they are offline or expenses are waiting to upload. */
export function OfflineBanner() {
  const { userId } = useAuth();
  const online = useOnline();
  const waiting = useQueuedCount(userId);
  if (online && waiting === 0) return null;

  const text = !online
    ? waiting > 0
      ? `Offline · ${waiting} ${waiting === 1 ? "expense" : "expenses"} saved on this phone`
      : "You are offline. New expenses are saved on this phone."
    : `${waiting} ${waiting === 1 ? "expense" : "expenses"} waiting to upload`;

  return (
    <div
      role="status"
      className="sticky top-0 z-40 flex items-center justify-center gap-2 bg-neutral-950 px-3 pb-1.5 pt-[calc(env(safe-area-inset-top)+0.375rem)] text-[12px] font-semibold text-[#FDB813]"
    >
      <CloudOff className="size-3.5 shrink-0" />
      <span className="truncate">{text}</span>
      {online && userId && (
        <button
          type="button"
          onClick={() => void retryQueue(userId)}
          className="ml-1 inline-flex items-center gap-1 rounded-full bg-[#FDB813] px-2 py-0.5 text-neutral-950 active:scale-95"
        >
          <RefreshCw className="size-3" /> Retry
        </button>
      )}
    </div>
  );
}
