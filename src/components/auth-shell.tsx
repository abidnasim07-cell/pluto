import type { ReactNode } from "react";

import { APP_NAME } from "@/lib/reimbursement";

/**
 * Amber sign-in surface: logo and a big title on the brand colour, then a white rounded sheet that
 * holds the form. Works the same on a phone and on a desktop screen.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  topRight,
}: {
  title: string;
  subtitle?: string | undefined;
  children: ReactNode;
  footer?: ReactNode;
  topRight?: ReactNode;
}) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center overflow-hidden bg-bc-accent px-4 pb-10 pt-[calc(env(safe-area-inset-top)+2rem)] sm:justify-center">
      <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-white/30" />
      <div className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-white/25" />
      <div className="pointer-events-none absolute right-10 top-1/2 size-24 rounded-full bg-black/5" />

      {topRight && (
        <div className="absolute right-4 top-[calc(env(safe-area-inset-top)+1rem)] z-20">
          {topRight}
        </div>
      )}
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-6 flex items-center gap-2.5 px-2 text-neutral-950">
          <span className="grid size-10 place-items-center rounded-xl bg-neutral-950 text-xl font-bold text-bc-accent">
            P
          </span>
          <span className="text-2xl font-bold tracking-tight">{APP_NAME}</span>
        </div>
        <h1 className="px-2 text-[34px] font-extrabold leading-tight tracking-tight text-neutral-950">
          {title}
        </h1>
        {subtitle && <p className="mt-1.5 px-2 text-[14px] text-neutral-800">{subtitle}</p>}

        <div className="mt-6 rounded-[2rem] bg-card p-6 shadow-[0_20px_50px_rgba(0,0,0,0.12)] sm:p-8">
          {children}
        </div>
        {footer && (
          <div className="mt-5 space-y-1 text-center text-sm text-neutral-900">{footer}</div>
        )}
      </div>
    </main>
  );
}

export const authInput =
  "h-12 rounded-full border-0 bg-neutral-100 px-5 text-base shadow-none focus-visible:ring-2 focus-visible:ring-bc-accent";
export const authButton = "h-12 w-full rounded-full text-[15px] font-semibold";
