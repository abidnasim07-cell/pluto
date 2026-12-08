import { cn } from "@/lib/utils";

/** Thin progress bar with the percentage, for receipt uploads. */
export function UploadBar({ percent, className }: { percent: number; className?: string }) {
  return (
    <div className={cn("space-y-1", className)}>
      <div
        role="progressbar"
        aria-label="Receipt upload"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 w-full overflow-hidden rounded-full bg-border"
      >
        <div
          className="h-full rounded-full bg-[#FDB813] transition-[width] duration-150"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-[12px] font-medium tabular-nums text-muted-foreground">
        Uploading receipt… {percent}%
      </p>
    </div>
  );
}
