# expenseit: Gmail receipts to Google Sheets expense tracker

**Turn the receipts and invoices sitting in your Gmail into a categorised Google Sheet and a monthly spending dashboard, with no bank login and no third-party app reading your mail.**

![Google Apps Script](https://img.shields.io/badge/Google%20Apps%20Script-4285F4?logo=google&logoColor=white)
![Google Sheets](https://img.shields.io/badge/Google%20Sheets-34A853?logo=googlesheets&logoColor=white)
![Gmail: read-only](https://img.shields.io/badge/Gmail-read--only-EA4335?logo=gmail&logoColor=white)
![Setup: about 10 minutes](https://img.shields.io/badge/setup-about%2010%20min-1f5fbf)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

![The expenseit dashboard, showing monthly spending by category (invented sample data)](docs/dashboard.png)
<sub>Dashboard screenshot uses invented sample data.</sub>

expenseit is open source (MIT) and runs entirely inside your own Google account as an Apps Script attached to a Google Sheet.
It only *reads* Gmail (scope `gmail.readonly`); it never labels, moves, sends or deletes mail,
and nothing leaves your account.

## Quick start

1. **Create a Google Sheet, then open Extensions → Apps Script** and paste in `Code.gs`, `Dashboard.html`, `Investments.gs` and `appsscript.json` (see [Files](#files)). Save.
2. **Reload the Sheet and choose Receipts → Set up sheets.** Approve the permissions (Google shows "unverified app" because it's your own script: Advanced → Go to project).
3. **Choose Receipts → Scan Gmail now.** Your receipts fill the Receipts and Summary tabs. For the dashboard, **Deploy → New deployment → Web app** (execute as *Me*, access *Only myself*) and open the URL.

Prefer a standalone script that isn't bound to the sheet? See [standalone/QUICKSTART.md](standalone/QUICKSTART.md).

## Files
| File | Goes where |
|---|---|
| `Code.gs` | Apps Script editor → `Code.gs` |
| `Dashboard.html` | Apps Script editor → new HTML file named `Dashboard` |
| `Investments.gs` | Apps Script editor → new script file named `Investments` (feeds the dashboard's Investments & dividends tab) |
| `appsscript.json` | Apps Script editor → Project Settings → tick "Show appsscript.json", then replace its contents |

## Full setup
1. Create a new Google Sheet (e.g. "Receipts").
2. **Extensions → Apps Script.** Paste the files as in the table above. Save.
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

## License
[MIT](LICENSE). Use it, change it, share it.
