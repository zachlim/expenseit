// ───────────── Investments view for the dashboard (separate file) ─────────────
// Add this as a new script file named "Investments" (File + → Script).
// It only reads the Receipts tab and reuses SHEET_RECEIPTS, HEADERS and COL from
// Code.gs, so Code.gs itself does not change. Works with both the sheet-bound
// Code.gs and standalone/Code.gs.

/** Called from Dashboard.html via google.script.run when the Investments tab opens. */
function getInvestmentData() {
  // Standalone script (standalone/Code.gs) opens the sheet by id via getSs_();
  // a script bound to the sheet can use the active spreadsheet.
  var ss = typeof getSs_ === 'function' ? getSs_() : SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_RECEIPTS);
  if (!sheet || sheet.getLastRow() < 2) return '[]';
  var tz = Session.getScriptTimeZone();
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length).getValues();
  var out = [];
  rows.forEach(function (r) {
    if (String(r[COL['Category']]) !== 'Investments & Transfers') return;
    var d = new Date(r[COL['Date']]), ok = !isNaN(d);
    var sgd = r[COL['Amount (SGD)']];
    out.push({
      d: ok ? d.toISOString() : '',
      y: ok ? Number(Utilities.formatDate(d, tz, 'yyyy')) : Number(r[COL['Year']]),
      m: ok ? Number(Utilities.formatDate(d, tz, 'MM')) : 0,
      merchant: String(r[COL['Merchant']] || ''), type: String(r[COL['Type']] || ''),
      cur: String(r[COL['Currency']] || ''), amt: r[COL['Amount']] === '' ? null : Number(r[COL['Amount']]),
      sgd: sgd === '' || sgd === null ? null : Number(sgd),
      flags: String(r[COL['Flags']] || ''), subj: String(r[COL['Subject']] || ''),
      from: String(r[COL['From']] || ''), link: String(r[COL['Gmail link']] || '')
    });
  });
  return JSON.stringify(out);
}
