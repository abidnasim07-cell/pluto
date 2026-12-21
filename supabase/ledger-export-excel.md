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
    {"Posting Date", type date}, {"Debit", type number}, {"Credit", type number},
    {"Submission Date", type datetimezone}, {"Approval Date", type datetimezone},
    {"Entry No.", Int64.Type}})
in
  Typed
```
3. Close and Load. Data, Refresh All gives the newest ledger. If Excel asks about privacy or credentials,
   choose Anonymous for this address. Refresh works in Excel desktop (also for a file kept on SharePoint).

Options on the address: `?reversed=no` hides reversed entries and their reversal lines, `?from=2026-12-01&to=2026-12-31`
limits the posting date, `?format=json` gives JSON.
