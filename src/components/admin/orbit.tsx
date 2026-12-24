import planet from "@/assets/planet-small.webp";

const RING = "M 10 120 A 250 62 0 0 0 510 120 A 250 62 0 0 0 10 120";
const MOST_MOONS = 9;

/**
 * Pluto with one moon for every claim waiting for a decision; a bigger claim is a bigger moon.
 * Decorative: the same numbers are written beside it.
 */
export function Orbit({ amounts }: { amounts: number[] }) {
  const shown = [...amounts].sort((a, b) => b - a).slice(0, MOST_MOONS);
  const top = shown[0] ?? 1;
  return (
    <div aria-hidden className="relative h-60 w-[520px] shrink-0 -rotate-12">
      <svg viewBox="0 0 520 240" className="absolute inset-0 size-full">
        <path d={RING} fill="none" stroke="white" strokeOpacity="0.28" />
      </svg>
      <img
        src={planet}
        alt=""
        width={224}
        height={224}
        className="absolute left-1/2 top-1/2 z-[2] size-56 -translate-1/2 rotate-12"
      />
      <svg viewBox="0 0 520 240" className="absolute inset-0 z-[3] size-full">
        <path d="M 10 120 A 250 62 0 0 0 510 120" fill="none" stroke="white" strokeOpacity="0.4" />
      </svg>
      {shown.map((a, i) => {
        const size = 11 + Math.round(15 * Math.sqrt(a / top));
        return (
          <span
            key={i}
            className="orbit-moon absolute left-0 top-0 rounded-full"
            style={{
              width: size,
              height: size,
              background:
                "radial-gradient(circle at 34% 30%, oklch(0.97 0.03 70), var(--peach) 45%, oklch(0.5 0.13 45))",
              animationDelay: `${-(46 / shown.length) * (i + 0.3)}s`,
            }}
          />
        );
      })}
    </div>
  );
}
