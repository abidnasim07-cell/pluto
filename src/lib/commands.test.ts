import { describe, expect, it } from "vitest";

import { matchCommands, type Command } from "./commands";

const cmd = (label: string, extra: Partial<Command> = {}): Command => ({
  label,
  hint: "Page",
  keywords: "",
  run: () => undefined,
  ...extra,
});
const list = [
  cmd("Payments", { keywords: "pay paid user" }),
  cmd("Ledger entries", { keywords: "ledger debit" }),
  cmd("Pluto Ledger", { secret: true }),
];
const labels = (q: string) => matchCommands(list, q).map((c) => c.label);

describe("matchCommands", () => {
  it("lists everything except secret commands when nothing is typed", () => {
    expect(labels("")).toEqual(["Payments", "Ledger entries"]);
  });
  it("needs every word to match", () => {
    expect(labels("pay user")).toEqual(["Payments"]);
    expect(labels("pay debit")).toEqual([]);
  });
  it("shows a secret command only once its whole name is typed", () => {
    expect(labels("pluto")).toEqual([]);
    expect(labels("pluto ledge")).toEqual([]);
    expect(labels("Pluto  Ledger")).toEqual(["Pluto Ledger"]);
  });
});
