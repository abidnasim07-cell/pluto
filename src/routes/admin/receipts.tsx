import { Link, createFileRoute } from "@tanstack/react-router";
import {
  Download,
  ExternalLink,
  FileArchive,
  FileDown,
  FileText,
  FilterX,
  Image as ImageIcon,
  Printer,
} from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  FilterTabs,
  FindBox,
  ListPage,
  ListSurface,
  PageHeader,
  PageNote,
  RibbonAction,
  fieldClass,
  pageWidth,
} from "@/components/bc/page";
import { NoAccess } from "@/components/no-access";
import { ListPageSkeleton, TableSkeleton } from "@/components/skeletons";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import { extOf, slug } from "@/lib/receipt-names";
import type { ReceiptLine } from "@/lib/receipt-pack";
import { useReceiptLines } from "@/lib/receipt-lines";
import { fetchReceiptFile, isCloudinaryPdf, openReceipt } from "@/lib/receipts";
import { useGradualRows } from "@/lib/use-gradual-rows";
import { cn } from "@/lib/utils";
import { errMsg, formatDate, formatINR, type ClaimStatus } from "@/lib/reimbursement";

// Loaded just after the page: the PDF library is large and the list does not need it.
const loadPack = () => import("@/lib/receipt-pack");

export const Route = createFileRoute("/admin/receipts")({
  head: () => ({ meta: [{ title: "Receipts — Pluto" }] }),
  component: ReceiptsPage,
});

type Tab = "all" | ClaimStatus;
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "all", label: "All" },
  { id: "submitted", label: "Awaiting approval" },
  { id: "approved", label: "Approved" },
  { id: "paid", label: "Paid" },
  { id: "rejected", label: "Rejected" },
];
/** Most receipts one pack builds at once, so a phone doesn't run out of memory. */
const MAX_PACK = 150;

function ReceiptsPage() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const allowed = isAdmin && can("receipts");
  const q = useReceiptLines(allowed);
  const [tab, setTab] = useState<Tab>("all");
  const [text, setText] = useState("");
  const [user, setUser] = useState("");
  const [category, setCategory] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [cover, setCover] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const idle = setTimeout(() => void loadPack(), 1200);
    return () => clearTimeout(idle);
  }, [allowed]);

  const all = useMemo(() => q.data ?? [], [q.data]);
  const users = useMemo(() => [...new Set(all.map((l) => l.user))].sort(), [all]);
  const categories = useMemo(() => [...new Set(all.map((l) => l.category))].sort(), [all]);
  const t = useDeferredValue(text).trim().toLowerCase();
  const shown = useMemo(() => {
    return all.filter(
      (l) =>
        (tab === "all" || l.status === tab) &&
        (!user || l.user === user) &&
        (!category || l.category === category) &&
        (!from || l.date >= from) &&
        (!to || l.date <= to) &&
        (!t ||
          `${l.documentNo} ${l.claimNo} ${l.user} ${l.description} ${l.source ?? ""} ${l.category} ${l.claimTitle}`
            .toLowerCase()
            .includes(t)),
    );
  }, [all, tab, user, category, from, to, t]);
  const rows = useGradualRows(shown);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length };
    for (const l of all) c[l.status] = (c[l.status] ?? 0) + 1;
    return c;
  }, [all]);

  const selected = shown.filter((l) => picked.has(l.itemId));
  const target = selected.length > 0 ? selected : [];
  const allShownPicked = shown.length > 0 && shown.every((l) => picked.has(l.itemId));
  const filtered = !!(text || user || category || from || to || tab !== "all");

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <PageNote>Only admins can open this page.</PageNote>;
  if (!can("receipts")) return <NoAccess right="receipts" featureOn={featureOn} />;

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /** Ticks every receipt in the list (as many as one pack can hold), or clears them again. */
  const toggleShown = () =>
    setPicked((p) => {
      const n = new Set(p);
      if (allShownPicked) for (const l of shown) n.delete(l.itemId);
      else for (const l of shown.slice(0, MAX_PACK)) n.add(l.itemId);
      return n;
    });

  /** Builds a pack and hands it over; shows progress on the ribbon while it works. */
  async function run(kind: "print" | "pdf" | "zip", lines: ReceiptLine[]) {
    if (lines.length === 0) return;
    if (lines.length > MAX_PACK) {
      toast.error(`Choose at most ${MAX_PACK} receipts at a time.`);
      return;
    }
    const progress = (d: number, t: number) => setBusy(`Preparing ${d} of ${t}…`);
    setBusy(`Preparing 0 of ${lines.length}…`);
    try {
      const pack = await loadPack();
      const res =
        kind === "zip"
          ? await pack.buildReceiptZip(lines, progress)
          : await pack.buildReceiptPdf(lines, { cover, onProgress: progress });
      const name = pack.packName(lines);
      if (kind === "print") pack.printPdf(res.bytes);
      else if (kind === "pdf") pack.saveBytes(res.bytes, `${name}.pdf`, "application/pdf");
      else pack.saveBytes(res.bytes, `${name}.zip`, "application/zip");
      if (res.missing.length)
        toast.warning(
          `${res.missing.length} receipt(s) could not be added: ${res.missing
            .slice(0, 3)
            .map((m) => `${m.documentNo} ${m.description}`)
            .join(", ")}${res.missing.length > 3 ? "…" : ""}`,
        );
      else
        toast.success(
          kind === "print"
            ? "Sent to print"
            : `Downloaded ${lines.length} receipt${lines.length === 1 ? "" : "s"}`,
        );
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function openOne(l: ReceiptLine, download: boolean) {
    try {
      if (isCloudinaryPdf(l.path)) {
        if (!download) return await openReceipt(l.claimId, l.path);
        const [pack, blob] = await Promise.all([loadPack(), fetchReceiptFile(l.claimId, l.path)]);
        pack.saveBytes(
          new Uint8Array(await blob.arrayBuffer()),
          `${l.documentNo}-${slug(l.description)}.pdf`,
          "application/pdf",
        );
        return;
      }
      const pack = await loadPack();
      const url = (await pack.signReceipts([l])).get(l.itemId);
      if (!url) throw new Error("Could not open the receipt");
      if (!download) {
        window.open(url, "_blank", "noopener,noreferrer");
        return;
      }
      const res = await fetch(url);
      if (!res.ok) throw new Error("Could not download the receipt");
      pack.saveBytes(
        new Uint8Array(await res.arrayBuffer()),
        `${l.documentNo}-${slug(l.description)}.${extOf(l.path)}`,
        res.headers.get("content-type") ?? "application/octet-stream",
      );
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  const claimLines = (claimId: string) => all.filter((l) => l.claimId === claimId);
  const pickedTotal = selected.reduce((s, l) => s + (l.approved ?? l.amount), 0);

  return (
    <ListPage>
      <PageHeader
        title="Receipts"
        subtitle={
          busy ??
          (selected.length > 0
            ? `${selected.length} selected · ${formatINR(pickedTotal)}`
            : `${shown.length} receipt${shown.length === 1 ? "" : "s"}`)
        }
      >
        <RibbonAction
          icon={Printer}
          tone="primary"
          disabled={target.length === 0 || !!busy}
          title={target.length ? undefined : "Tick receipts in the list first"}
          onClick={() => void run("print", target)}
        >
          Print{target.length ? ` ${target.length}` : ""}
        </RibbonAction>
        <RibbonAction
          icon={FileDown}
          disabled={target.length === 0 || !!busy}
          onClick={() => void run("pdf", target)}
        >
          Download PDF
        </RibbonAction>
        <RibbonAction
          icon={FileArchive}
          disabled={target.length === 0 || !!busy}
          onClick={() => void run("zip", target)}
        >
          Download ZIP
        </RibbonAction>
        <label className="flex cursor-pointer items-center gap-1.5 px-2 text-[13px]">
          <Checkbox checked={cover} onCheckedChange={(v) => setCover(v === true)} />
          Cover sheet per claim
        </label>
        <RibbonAction disabled={shown.length === 0} onClick={toggleShown}>
          {allShownPicked ? "Clear selection" : "Select shown"}
        </RibbonAction>
      </PageHeader>
      <FilterTabs
        tabs={TABS.map((t) => ({ ...t, count: counts[t.id] ?? 0 }))}
        value={tab}
        onChange={setTab}
        right={
          <FindBox
            className="sm:w-80"
            label="Search document no., user, description…"
            value={text}
            onChange={setText}
          />
        }
      />
      <div
        role="group"
        aria-label="Filters"
        className={cn(
          pageWidth,
          "flex shrink-0 flex-wrap items-center gap-2 pt-3 text-[13px] print:hidden",
        )}
      >
        <select
          className={cn(fieldClass, "max-w-52")}
          value={user}
          onChange={(e) => setUser(e.target.value)}
          aria-label="User"
        >
          <option value="">All users</option>
          {users.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
        <select
          className={cn(fieldClass, "max-w-52")}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Category"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-muted-foreground">
          From
          <Input
            type="date"
            className={cn(fieldClass, "w-36 md:text-[13px]")}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-1.5 text-muted-foreground">
          To
          <Input
            type="date"
            className={cn(fieldClass, "w-36 md:text-[13px]")}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 gap-1.5 rounded-full"
            onClick={() => {
              setText("");
              setUser("");
              setCategory("");
              setFrom("");
              setTo("");
              setTab("all");
            }}
          >
            <FilterX className="size-3.5" /> Clear filters
          </Button>
        )}
      </div>
      <ListSurface>
        {q.isLoading ? (
          <TableSkeleton rows={10} cols={9} />
        ) : q.isError ? (
          <EmptyState>Could not load receipts: {errMsg(q.error)}</EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState>{all.length === 0 ? "No receipts yet." : "No receipts match."}</EmptyState>
        ) : (
          <Table className="text-[13px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    aria-label="Select all shown"
                    checked={allShownPicked}
                    onCheckedChange={toggleShown}
                  />
                </TableHead>
                <TableHead>Document no.</TableHead>
                <TableHead>Claim no.</TableHead>
                <TableHead>Expense date</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-44 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((l) => {
                const pdf = extOf(l.path) === "pdf";
                return (
                  <TableRow
                    key={l.itemId}
                    data-state={picked.has(l.itemId) ? "selected" : undefined}
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={`Select ${l.documentNo} ${l.description}`}
                        checked={picked.has(l.itemId)}
                        onCheckedChange={() => toggle(l.itemId)}
                      />
                    </TableCell>
                    <TableCell>
                      <Link
                        to="/admin/claims/$id"
                        params={{ id: l.claimId }}
                        className="whitespace-nowrap font-mono text-primary underline-offset-2 hover:underline"
                      >
                        {l.documentNo}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-muted-foreground">
                      {l.claimNo}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(l.date)}</TableCell>
                    <TableCell className="whitespace-nowrap">{l.user}</TableCell>
                    <TableCell className="max-w-56 truncate" title={l.description}>
                      <span className="mr-1.5 inline-flex align-[-2px] text-muted-foreground">
                        {pdf ? (
                          <FileText className="size-3.5" />
                        ) : (
                          <ImageIcon className="size-3.5" />
                        )}
                      </span>
                      {l.description}
                    </TableCell>
                    <TableCell className="max-w-40 truncate">{l.category}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(l.amount)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {l.approved === null ? "—" : formatINR(l.approved)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={l.status} />
                    </TableCell>
                    <TableCell className="py-1">
                      <div className="flex items-center justify-end whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 rounded-full"
                          title="Open"
                          aria-label={`Open: ${l.documentNo} ${l.description}`}
                          onClick={() => void openOne(l, false)}
                        >
                          <ExternalLink className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 rounded-full"
                          title="Download original"
                          aria-label={`Download original: ${l.documentNo} ${l.description}`}
                          onClick={() => void openOne(l, true)}
                        >
                          <Download className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 rounded-full"
                          title="Print this receipt"
                          aria-label={`Print this receipt: ${l.documentNo} ${l.description}`}
                          disabled={!!busy}
                          onClick={() => void run("print", [l])}
                        >
                          <Printer className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 rounded-full px-3 text-[13px] text-primary"
                          title={`Print every receipt of ${l.documentNo} with its cover sheet`}
                          disabled={!!busy}
                          onClick={() => void run("print", claimLines(l.claimId))}
                        >
                          Whole claim
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </ListSurface>
    </ListPage>
  );
}
