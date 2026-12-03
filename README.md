#expenseit: Gmail receipts to Google Sheets expense tracker (about 10 mins)

Runs entirely inside your own Google account as an Apps Script attached to a Google Sheet.
It only *reads* Gmail (scope `gmail.readonly`); it never labels, moves, sends or deletes mail,
and nothing leaves your account.

## Files
| File | Goes where |
|---|---|
| `Code.gs` | Apps Script editor → `Code.gs` |
| `Dashboard.html` | Apps Script editor → new HTML file named `Dashboard` |
| `Investments.gs` | Apps Script editor → new script file named `Investments` (feeds the dashboard's Investments & dividends tab) |
| `appsscript.json` | Apps Script editor → Project Settings → tick "Show appsscript.json", then replace its contents |

## Steps
1. Create a new Google Sheet (e.g. "Receipts").
2. **Extensions → Apps Script.** Paste the three files as in the table above. Save.
3. In the editor, **Services (+) → Gmail API → Add** (the manifest already declares it; this just confirms it).
4. Reload the Sheet. A **Receipts** menu appears.
5. **Receipts → Set up sheets.** Approve the permissions (Google shows "unverified app" because it's your own script: Advanced → Go to project).
6. Optional: in the **Config** tab set `SCAN_AFTER` (e.g. `2023/01/01`) to limit the first scan. Blank scans all mail.
7. **Receipts → Scan Gmail now.** Big mailboxes continue automatically in 1-minute chunks (Apps Script's 6-minute limit) until done; a toast says "Scan complete".
8. **Receipts → Turn on daily auto-scan** to pick up new receipts every morning (~6 AM).
9. Dashboard: **Deploy → New deployment → Web app**, execute as *Me*, access *Only myself*. Open the URL.

## Tabs
- **Receipts** — one row per receipt: Date, Year, Month, Merchant, Category, Type, Currency, Amount, Amount (SGD), Include, Flags, Subject, From, Attachments, Gmail link.
  You can edit Category or untick Include; rescans never overwrite existing rows.
- **Summary** — totals by Year → Month × Category (SGD, Include-ticked rows only). Rebuilt after each scan, or via *Receipts → Rebuild summary*.
- **Rules** — ordered category rules (first match wins). The code ships with generic rules only; put your own merchants here. Add a row like `kopi corner | any | Food & Dining`, then *Receipts → Re-classify uncategorised rows*. Patterns are plain text or `/regex/`.
- **Config** — default currency, extra search terms, and approximate FX rates to SGD (edit these to your own).

## What to expect (known limits)
- Amounts come from the email body. **PDF-only receipts** (e.g. Sixt invoices) are listed with the attachment name and flagged "amount only in PDF".
- **Foreign currency**: if the email shows the SGD actually charged (Stripe's "Charged S$…"), that is used. Otherwise the SGD column uses your Config rate and is flagged approximate.
- **Duplicates**: when a payment app (ShopBack Pay, PayPal…) sends its own receipt for something the merchant also receipted (same SGD amount within a day), the payment-app row is unticked and flagged. **Prepayment** invoices are left out of totals since a final invoice usually follows.
- Anything with a flag in **Flags** is worth a glance; the dashboard's "Need a look" tile filters to them.
