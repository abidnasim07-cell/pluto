import { cn } from "@/lib/utils";
import planetMark from "@/assets/planet-mark.webp";

/** The "Orbit P" logo, the same as the Android app: a pale P holding the planet. */
export function OrbitMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 312 396" aria-hidden className={cn("h-8 w-auto", className)}>
      <path
        fill="oklch(0.9652 0.025 69.4)"
        d="M156 0a156 156 0 1 1-72 294.4V354a42 42 0 0 1-84 0V156A156 156 0 0 1 156 0Z"
      />
      <circle cx="156" cy="156" r="96" fill="oklch(0.16 0.045 268.7)" />
      <image href={planetMark} x="76" y="76" width="160" height="160" />
    </svg>
  );
}
