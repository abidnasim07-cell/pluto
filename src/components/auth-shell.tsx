import type { ReactNode } from "react";

import { OrbitMark } from "@/components/admin/brand";
import { APP_NAME } from "@/lib/reimbursement";

/**
 * Sign-in surface: logo and a big title, then a white rounded sheet that holds the form. On a
 * phone it sits on the amber brand colour; on a desktop screen the form is on the left and Pluto
 * rises on the right (.auth-space and .auth-planet in styles.css).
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
    <main className="auth-space relative flex min-h-dvh flex-col items-center overflow-hidden bg-bc-accent px-4 pb-10 pt-[calc(env(safe-area-inset-top)+2rem)] sm:justify-center md:items-start md:px-[clamp(3rem,9vw,11rem)] md:pt-10">
      <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-white/30 md:hidden" />
      <div className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-white/25 md:hidden" />
      <div className="pointer-events-none absolute right-10 top-1/2 size-24 rounded-full bg-black/5 md:hidden" />
      <div aria-hidden className="auth-planet pointer-events-none" />

      {topRight && (
        <div className="absolute right-4 top-[calc(env(safe-area-inset-top)+1rem)] z-20 md:right-8 md:top-7">
          {topRight}
        </div>
      )}
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-6 flex items-center gap-2.5 px-2 text-neutral-950 md:mb-8 md:px-0 md:text-white">
          <span className="grid size-10 place-items-center rounded-xl bg-neutral-950 text-xl font-bold text-bc-accent md:hidden">
            P
          </span>
          <OrbitMark className="hidden h-11 md:block" />
          <span className="font-display text-2xl font-bold tracking-tight">{APP_NAME}</span>
        </div>
        <h1 className="px-2 font-display text-[34px] font-extrabold leading-tight tracking-tight text-balance text-neutral-950 md:px-0 md:text-[clamp(2.75rem,4.4vw,4rem)] md:leading-[1.02] md:text-white">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 px-2 text-[14px] text-neutral-800 md:px-0 md:text-white/75">
            {subtitle}
          </p>
        )}

        <div className="mt-6 rounded-[2rem] bg-card p-6 text-foreground shadow-[0_20px_50px_rgba(0,0,0,0.12)] sm:p-8">
          {children}
        </div>
        {footer && (
          <div className="mt-5 space-y-1 text-center text-sm text-neutral-900 md:text-left md:text-white/85">
            {footer}
          </div>
        )}
      </div>
    </main>
  );
}

export const authInput =
  "h-12 rounded-full border-0 bg-neutral-100 px-5 text-base shadow-none focus-visible:ring-2 focus-visible:ring-bc-accent md:text-base";
export const authButton = "h-12 w-full rounded-full text-[15px] font-semibold";
