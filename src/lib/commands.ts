/** One thing the search can open or do. */
export interface Command {
  label: string;
  hint: string;
  keywords: string;
  /** Left out of every list and suggestion until the full name is typed. */
  secret?: boolean;
  run: () => void;
}

/** The only way to find a secret command: type its whole name. */
const SECRET_PHRASE = "pluto ledger";

/** Commands that match every typed word; all of them (secret ones aside) when nothing is typed. */
export function matchCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  // A secret command shows only once its whole name has been typed.
  const unlocked = words.join(" ").includes(SECRET_PHRASE);
  const visible = commands.filter((c) => !c.secret || unlocked);
  if (words.length === 0) return visible;
  return visible.filter((c) => {
    const hay = `${c.label} ${c.hint} ${c.keywords}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
