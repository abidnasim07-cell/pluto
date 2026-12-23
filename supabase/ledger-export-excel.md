# Pluto Ledger in Excel (live connection)

1. Make a token (once). In the Supabase SQL editor run:
   `select public.create_ledger_export_token('<organisation id>', 'Excel on my laptop');`
   Copy the `plx_...` text it returns and keep it private: it opens the ledger of that organisation.
   To switch it off: `update public.ledger_export_tokens set revoked_at = now() where name = 'Excel on my laptop';`
2. In Excel: Data, Get Data, From Other Sources, Blank Query, Advanced Editor. Paste:

```
let
  Source = Csv.Document(
    Web.Contents("https://nophyvifnuzrdwhjegde.supabase.co/functions/v1/ledger-export",
      [Headers = [Authorization = "Bearer PASTE_TOKEN_HERE"]]),
    [Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv]),
  Headers = Table.PromoteHeaders(Source, [PromoteAllScalars = true]),
  Typed = Table.TransformColumnTypes(Headers, {
    {"Expense Date", type date}, {"Amount", type number},
    {"Claimed Amount", type number}, {"Claim Approved Amount", type number},
    {"Submission Date", type datetimezone}, {"Approval Date", type datetimezone},
    {"Entry No.", Int64.Type}})
in
  Typed
```
3. Close and Load. Data, Refresh All gives the newest ledger. If Excel asks about privacy or credentials,
   choose Anonymous for this address. Refresh works in Excel desktop (also for a file kept on SharePoint).

Options on the address: `?reversed=no` hides reversed entries and their reversal lines, `?from=2026-12-01&to=2026-12-31`
limits the expense date, `?fy=2026-27` gives one financial year (April to March), `?since_entry=170`
gives only entries numbered above 170, `?format=json` gives JSON. Every row also carries `FY` and `Month` (YYYY-MM).

## Dates from cells in Excel (no script editing)

Make a small table on a sheet, name it `Filters` (Table Design, Table Name), with one row:

| From | To | FY | Reversed |
| --- | --- | --- | --- |
| 2026-04-01 | 2027-03-31 | | no |

Leave a cell empty to skip that filter. Then use this query instead of the one above (paste your token once, or keep
it in another `Filters`-style cell and read it the same way):

```
let
  F = Excel.CurrentWorkbook(){[Name = "Filters"]}[Content]{0},
  Clean = (v) => if v = null or v = "" then null else Text.From(v),
  Pairs = {{"from", Clean(F[From])}, {"to", Clean(F[To])}, {"fy", Clean(F[FY])}, {"reversed", Clean(F[Reversed])}},
  Query = Record.FromList(List.Transform(List.Select(Pairs, each _{1} <> null), each _{1}),
                          List.Transform(List.Select(Pairs, each _{1} <> null), each _{0})),
  Source = Csv.Document(
    Web.Contents("https://nophyvifnuzrdwhjegde.supabase.co/functions/v1/ledger-export",
      [Query = Query, Headers = [Authorization = "Bearer PASTE_TOKEN_HERE"]]),
    [Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv]),
  Headers = Table.PromoteHeaders(Source, [PromoteAllScalars = true]),
  Typed = Table.TransformColumnTypes(Headers, {
    {"Expense Date", type date}, {"Amount", type number},
    {"Claimed Amount", type number}, {"Claim Approved Amount", type number},
    {"Submission Date", type datetimezone}, {"Approval Date", type datetimezone},
    {"Entry No.", Int64.Type}})
in
  Typed
```

Change a cell, then Data, Refresh All. For automatic refresh: Data, Queries and Connections, right click the query,
Properties, "Refresh every N minutes" and "Refresh data when opening the file".

## Bills and claim link

Each row of a claim also has `Claim` (title), `Bill` (Yes = every line has a bill, Partly, No; blank for payments),
`Bills` (e.g. 2/3: lines with a bill / all lines), `Claimed Amount`, `Claim Approved Amount`, `Cut Reason` and
`Claim Link`. The link opens the claim in Pluto, where the bills are; it needs the Pluto sign-in, so it is safe to
share. Excel does not make a loaded column clickable by itself: next to the table type
`=HYPERLINK([@[Claim Link]], "Open")` in a new column (a table fills it for every row) and it stays after refresh.
Filter `Bill` = No to see approved claims without a bill.
