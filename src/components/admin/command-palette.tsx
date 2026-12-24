import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, ReceiptText } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

import { StatusBadge } from "@/components/status-badge";
import {
  Command as CommandRoot,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { matchCommands, type Command } from "@/lib/commands";
import { useAllClaims } from "@/lib/queries";
import { docRef, docSearchText, formatINR, personName } from "@/lib/reimbursement";

const MOST_CLAIMS = 6;

/** Search from anywhere (Ctrl K): pages, actions, and any claim by number, user or description. */
export function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: Command[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[12vh] max-w-xl translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Type to find a page, an action or a claim, then press Enter.
        </DialogDescription>
        <Results commands={commands} close={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Results({ commands, close }: { commands: Command[]; close: () => void }) {
  const navigate = useNavigate();
  const claims = useAllClaims(true);
  const [query, setQuery] = useState("");
  const typed = useDeferredValue(query).trim().toLowerCase();
  const pages = matchCommands(commands, query);
  const found = useMemo(
    () =>
      typed.length < 2
        ? []
        : (claims.data ?? [])
            .filter(
              (c) =>
                c.status !== "draft" &&
                (docSearchText(c).includes(typed) ||
                  c.title.toLowerCase().includes(typed) ||
                  personName(c.profiles).toLowerCase().includes(typed)),
            )
            .slice(0, MOST_CLAIMS),
    [claims.data, typed],
  );

  return (
    <CommandRoot shouldFilter={false} loop className="rounded-none">
      <CommandInput
        aria-label="Search"
        value={query}
        onValueChange={setQuery}
        placeholder="Search pages, actions and claims"
        className="h-14 text-base"
      />
      <CommandList className="max-h-[56vh] p-1.5">
        <CommandEmpty>Nothing matches that.</CommandEmpty>
        {pages.length > 0 && (
          <CommandGroup heading="Go to">
            {pages.map((c) => (
              <CommandItem
                key={c.label}
                value={`page ${c.label}`}
                className="cursor-pointer rounded-lg px-3 py-2.5"
                onSelect={() => {
                  close();
                  c.run();
                }}
              >
                <ArrowRight className="text-muted-foreground" />
                {c.label}
                <span className="ml-auto text-xs text-muted-foreground">{c.hint}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {found.length > 0 && (
          <CommandGroup heading="Claims">
            {found.map((c) => (
              <CommandItem
                key={c.id}
                value={`claim ${c.id}`}
                className="cursor-pointer rounded-lg px-3 py-2.5"
                onSelect={() => {
                  close();
                  void navigate({ to: "/admin/claims/$id", params: { id: c.id } });
                }}
              >
                <ReceiptText className="text-muted-foreground" />
                <span className="w-20 shrink-0 text-xs text-muted-foreground tabular-nums">
                  {docRef(c)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {c.title}
                  <span className="text-muted-foreground"> · {personName(c.profiles)}</span>
                </span>
                <span className="tabular-nums">{formatINR(c.total_amount)}</span>
                <StatusBadge status={c.status} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandRoot>
  );
}
