/**
 * expenseit (Gmail receipt organizer) — Google Apps Script, bound to a Google Sheet.
 *
 * Scans Gmail (read-only) for receipts/invoices, extracts merchant, date,
 * amount and currency, classifies each by category, and writes one row per
 * receipt into the "Receipts" tab. "Summary" is rebuilt with totals by
 * Year × Month × Category. A web-app dashboard (Dashboard.html) reads the
 * same sheet.
 *
 * Privacy: uses only the gmail.readonly scope. Nothing is sent anywhere;
 * all data stays in your Google account (this Sheet).
 */

// ───────────────────────────── Configuration ─────────────────────────────

var SPREADSHEET_ID = 'PASTE_YOUR_SHEET_ID_HERE'; // from the sheet URL: docs.google.com/spreadsheets/d/<ID>/edit
function getSs_() { return SpreadsheetApp.openById(SPREADSHEET_ID); }

/** ▶ Run this once: sets up the sheet, scans Gmail, and turns on the daily scan. */
function start() {
  setup();
  installDailyTrigger();
  scanReceipts();
}

var SHEET_RECEIPTS = 'Receipts';
var SHEET_SUMMARY  = 'Summary';
var SHEET_RULES    = 'Rules';
var SHEET_CONFIG   = 'Config';

var HEADERS = ['Date', 'Year', 'Month', 'Merchant', 'Category', 'Type',
  'Currency', 'Amount', 'Amount (SGD)', 'Include', 'Flags', 'Subject',
  'From', 'Attachments', 'Gmail link', 'Message ID'];
var COL = {}; HEADERS.forEach(function (h, i) { COL[h] = i; });

var DEFAULT_CONFIG = [
  ['Key', 'Value', 'Notes'],
  ['SCAN_AFTER', '', 'yyyy/mm/dd. Optional earliest date to scan. LOOKBACK_MONTHS still applies; the later of the two wins.'],
  ['DEFAULT_CURRENCY', 'SGD', 'Currency assumed when a receipt shows a bare "$".'],
  ['EXTRA_QUERY', '', 'Optional extra Gmail search terms, e.g. -from:newsletter@shop.com'],
  ['FX_USD', 1.29, 'SGD per 1 unit. Approximate — edit to your own rates.'],
  ['FX_EUR', 1.50, ''],
  ['FX_GBP', 1.72, ''],
  ['FX_AUD', 0.85, ''],
  ['FX_MYR', 0.30, ''],
  ['FX_JPY', 0.0086, ''],
  ['FX_HKD', 0.166, ''],
  ['FX_THB', 0.039, ''],
  ['FX_IDR', 0.000080, ''],
  ['FX_CNY', 0.18, ''],
  ['MAX_AMOUNT_SGD', 20000, 'Amounts above this are treated as a misread and left out of totals until you check them.'],
  ['LOOKBACK_MONTHS', 24, 'Only scan mail from the last N months (24 = rolling 2 years). 0 = no limit. Older rows already in the sheet are kept.'],
  ['LAST_SCAN_EPOCH', '', 'Managed by the script.']
];

// Ordered: first match wins. Field: from | subject | body | any.
// Pattern: plain text (case-insensitive "contains") or /regex/.
var DEFAULT_RULES = [
  ['Pattern', 'Field', 'Category'],
  ['steampowered.com', 'from', 'Gaming'],
  ['bolt.eu', 'from', 'Transport'],
  ['/\\bendowus\\b|\\bmoomoo\\b|\\bfutu\\b|\\bsyfe\\b|\\bstashaway\\b|tiger ?brokers|interactive brokers|\\bibkr\\b|\\bsaxo\\b|\\bwebull\\b|digiportfolio|savings bonds|government securities|treasury bill|\\bt-bill|\\bcdp\\b|\\bsrs\\b|currency exchange|fund transfer|funds transfer/', 'any', 'Investments & Transfers'],
  ['/grab ?food|food delivery|foodpanda|deliveroo/', 'any', 'Food & Dining'],
  ['/grab ?mart|fairprice|redmart|cold storage|sheng siong|giant\\.sg|don don donki/', 'any', 'Groceries'],
  ['grab.com', 'from', 'Transport'],
  ['tada.global', 'from', 'Transport'],
  ['uber.com', 'from', 'Transport'],
  ['/gojek|comfortdelgro|cdgtaxi|zig|ryde|simplygo|transitlink|\\btada\\b|lalamove/', 'any', 'Transport'],
  ['/sixt|hertz|\\bavis\\b|europcar|agoda|booking\\.com|airbnb|expedia|trip\\.com|klook|singaporeair|scoot|jetstar|airasia|qantas|emirates|\\bhotel|\\bihg\\b|marriott|hilton|\\baccor\\b/', 'any', 'Travel'],
  ['/automobile association|aas\\.com\\.sg|\\bshell\\b|\\bcaltex\\b|\\besso\\b|\\bspc\\b|sinopec|\\bparking\\b|parkalot|carpark|charge\\+|sp mobility|bluesg|lta\\.gov|\\berp\\b/', 'any', 'Car & Motoring'],
  ['/medical|clinic|dental|hospital|pharmacy|guardian|watsons|polyclinic|health/', 'any', 'Health & Medical'],
  ['/import duty/', 'subject', 'Government & Tax'],
  ['/singtel|starhub|\\bm1\\b|circles\\.life|simba|giga|myrepublic|viewqwest|sp group|spgroup|senoko|geneco|keppel electric|tuas power|pub\\.gov/', 'any', 'Utilities & Telco'],
  ['/insurance|prudential|aia\\b|great eastern|income\\.com|ntuc income|fwd|singlife|allianz|axa/', 'any', 'Insurance'],
  ['/openai|anthropic|chatgpt|github|notion|figma|canva|adobe|dropbox|atlassian|cloudflare|\\baws\\b|digitalocean|namecheap|godaddy|1password/', 'any', 'Software & SaaS'],
  ['/apple\\.com|itunes|app store|google play|youtube|netflix|spotify|disney|microsoft|xbox|playstation|steam|nintendo|audible|kindle|patreon|substack/', 'any', 'Digital Subscriptions'],
  ['/urbancompany|urban company|cleaning|helpling|aircon|plumb|handyman|laundry/', 'any', 'Home Services'],
  ['/shopee|lazada|amazon|qoo10|taobao|aliexpress|temu|shein|uniqlo|ikea|courts|harvey norman|challenger|best denki|zalora|decathlon|etsy/', 'any', 'Shopping'],
  ['/\\biras\\b|ica\\.gov|\\bcpf\\b|\\bhdb\\b|gov\\.sg/', 'any', 'Government & Tax'],
  ['/udemy|coursera|skillsfuture|school|tuition|university|edx/', 'any', 'Education'],
  ['/cinema|golden village|gv\\.com|shaw|cathay|sistic|ticketmaster|eventbrite/', 'any', 'Entertainment'],
  ['/restaurant|cafe|coffee|starbucks|mcdonald|kfc|dining|chope|burpple/', 'any', 'Food & Dining'],
  ['/gym|fitness|classpass|anytime fitness|activesg|yoga/', 'any', 'Fitness']
];

// Senders that pay on behalf of a merchant: the payee is taken from the subject,
// and a matching receipt from the real merchant is treated as a duplicate.
var PROCESSOR_DOMAINS = ['paypal', 'shopback', 'atome', 'hoolah', 'pacenow', 'grabpay', '2c2p'];
// Senders that email on behalf of the merchant: the merchant name is in the subject.
var ON_BEHALF_DOMAINS = PROCESSOR_DOMAINS.concat(['stripe.com', 'paddle.com', 'lemonsqueezy', 'gumroad', 'fastspring']);

// Added Dec 2026: bookings, upgrades, utility auto-payments, booking cancellations and
// non-English orders, which use none of the words below.
var NEW_SOURCE_TERMS =
  'subject:"booking confirmation" subject:"thank you for booking" subject:"upgrade has been accepted" ' +
  'subject:"successful payment" subject:"cancelled your booking" subject:"cancelled agoda booking" ' +
  'subject:ordine subject:commande subject:pedido subject:bestellung ' +
  'subject:"trip with uber" subject:"your bolt ride"'; // Uber ride receipts, Bolt ride receipts

var SEARCH_QUERY =
  '{subject:receipt subject:invoice subject:"e-receipt" subject:"order confirmation" ' +
  'subject:"payment confirmation" subject:"payment received" subject:"your order" ' +
  'subject:"tax invoice" subject:"your trip" subject:"thanks for your order" category:purchases ' +
  NEW_SOURCE_TERMS + '} ' +
  '-in:sent -in:chats -in:drafts';

// One-off look back for the email types added in Dec 2026 (see backfillNewSources).
var BACKFILL_QUERY = '{' + NEW_SOURCE_TERMS + '} -in:sent -in:chats -in:drafts';

var MAX_RUNTIME_MS = 4.5 * 60 * 1000; // stay under the 6-minute Apps Script limit

// ─────────────────────────────── Menu / UI ───────────────────────────────

function onOpen() {
  try { SpreadsheetApp.getUi() .createMenu('Receipts')
    .addItem('Set up sheets', 'setup')
    .addItem('Scan Gmail now', 'scanReceipts')
    .addItem('Rebuild summary', 'rebuildSummary')
    .addItem('Re-classify uncategorised rows', 'reclassifyUncategorised')
    .addItem('Repair amounts in existing rows', 'repairExistingRows')
    .addItem('Fill missing amounts & put spending back in', 'fillMissingAmounts')
    .addSeparator()
    .addItem('Turn on daily auto-scan', 'installDailyTrigger')
    .addItem('Turn off auto-scan', 'removeAllTriggers')
    .addToUi(); } catch (e) {}
}

function setup() {
  var ss = getSs_();
  ensureSheet_(ss, SHEET_RECEIPTS, [HEADERS]);
  ensureSheet_(ss, SHEET_SUMMARY, [['Run "Scan Gmail now" first.']]);
  ensureSheet_(ss, SHEET_RULES, DEFAULT_RULES);
  ensureSheet_(ss, SHEET_CONFIG, DEFAULT_CONFIG);
  var r = ss.getSheetByName(SHEET_RECEIPTS);
  r.setFrozenRows(1);
  r.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
}

function ensureSheet_(ss, name, rows) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  }
  return sh;
}

// ──────────────────────────────── Scanning ────────────────────────────────

// Only one job (scan or repair) may touch the sheet at a time. Otherwise one
// job writes back its stale copy of the rows over the other's changes.
function withLock_(retryFn, fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    deleteTriggers_(retryFn);
    ScriptApp.newTrigger(retryFn).timeBased().after(60 * 1000).create();
    return;
  }
  try { fn(); } finally { lock.releaseLock(); }
}

function scanReceipts() { withLock_('continueScan_', scanReceiptsLocked_); }

/**
 * ▶ Run once after the Dec 2026 update. Looks back over the whole scan window
 * (LOOKBACK_MONTHS) for only the newly added email types: airline and hotel
 * booking confirmations, upgrade bids, SP utility auto-payments, booking
 * cancellations, non-English order emails, Uber ride receipts and Bolt ride
 * receipts. It also moves existing Steam rows to Gaming. Rows already in the
 * sheet are never added twice. Runs in the background like a normal scan.
 */
function backfillNewSources() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('SCAN_QUERY')) {
    toast_('A scan is still running. Try again in a few minutes.');
    return;
  }
  moveSenderCategories_();
  regroupBookings_();
  var after = windowStartEpoch_(readConfig_(), Date.now());
  props.setProperty('SCAN_QUERY', BACKFILL_QUERY + (after ? ' after:' + after : ''));
  props.setProperty('BACKFILL', '1');
  props.deleteProperty('PAGE_TOKEN');
  scanReceipts();
}

function scanReceiptsLocked_() {
  var started = Date.now();
  setup();
  var ss = getSs_();
  var cfg = readConfig_();
  var rules = readRules_();
  var props = PropertiesService.getScriptProperties();
  var sheet = ss.getSheetByName(SHEET_RECEIPTS);

  // Already-imported message IDs, so rescans never duplicate or overwrite your edits.
  var known = {};
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, COL['Message ID'] + 1, sheet.getLastRow() - 1, 1).getValues()
      .forEach(function (r) { known[r[0]] = true; });
  }

  var scanStart = props.getProperty('SCAN_START') || String(Math.floor(started / 1000));
  props.setProperty('SCAN_START', scanStart);

  if (cfg.LOOKBACK_MONTHS === undefined) writeConfig_('LOOKBACK_MONTHS', 24);

  // The query is fixed for the whole scan (including background continuations),
  // because a Gmail page token only works with the query that produced it.
  var q = props.getProperty('SCAN_QUERY');
  if (!q) {
    props.deleteProperty('PAGE_TOKEN'); // token from an older version of the query
    var after = Math.max(Number(cfg.LAST_SCAN_EPOCH) || 0, windowStartEpoch_(cfg, started));
    q = SEARCH_QUERY + (after ? ' after:' + after : '');
    if (cfg.EXTRA_QUERY) q += ' ' + cfg.EXTRA_QUERY;
    props.setProperty('SCAN_QUERY', q);
  }

  var pageToken = props.getProperty('PAGE_TOKEN') || null;
  var added = 0, buffer = [];
  var timedOut = false;

  try {
  do {
    var res = Gmail.Users.Messages.list('me', { q: q, maxResults: 100, pageToken: pageToken });
    var msgs = res.messages || [];
    for (var i = 0; i < msgs.length; i++) {
      if (known[msgs[i].id]) continue;
      var full = Gmail.Users.Messages.get('me', msgs[i].id, { format: 'full' });
      var row = buildRow_(full, cfg, rules);
      if (row) { buffer.push(row); added++; }
      known[msgs[i].id] = true;
    }
    if (buffer.length) { appendRows_(sheet, buffer); buffer = []; }
    pageToken = res.nextPageToken || null;
    if (pageToken && Date.now() - started > MAX_RUNTIME_MS) { timedOut = true; break; }
  } while (pageToken);
  } catch (e) {
    // Usually a daily Gmail quota on very large mailboxes: keep what we have, retry later.
    if (buffer.length) appendRows_(sheet, buffer);
    if (pageToken) props.setProperty('PAGE_TOKEN', pageToken);
    deleteTriggers_('continueScan_');
    var perMinute = /per minute/i.test(e.message);
    ScriptApp.newTrigger('continueScan_').timeBased().after((perMinute ? 2 : 60) * 60 * 1000).create();
    toast_('Paused after ' + added + ' receipts (' + e.message + '). Resuming in ' + (perMinute ? '2 minutes.' : 'an hour.'));
    return;
  }

  if (timedOut) {
    // Resume automatically in a minute from where we stopped.
    props.setProperty('PAGE_TOKEN', pageToken);
    scheduleContinuation_();
    toast_('Imported ' + added + ' so far; continuing in the background…');
    return;
  }

  props.deleteProperty('PAGE_TOKEN');
  props.deleteProperty('SCAN_START');
  props.deleteProperty('SCAN_QUERY');
  // Go back one day so mail delivered during the scan is not missed (IDs dedupe it).
  // A backfill only covers the new email types, so it leaves the daily scan's position alone.
  if (props.getProperty('BACKFILL')) props.deleteProperty('BACKFILL');
  else writeConfig_('LAST_SCAN_EPOCH', Number(scanStart) - 86400);
  deleteTriggers_('continueScan_');
  markDuplicates_();
  rebuildSummary();
  toast_('Scan complete. ' + added + ' new receipts.');
}

function continueScan_() { scanReceipts(); }

function appendRows_(sheet, rows) {
  var start = sheet.getLastRow() + 1;
  // Month ("11-Nov") must stay text, or Sheets turns it into a date.
  sheet.getRange(start, COL['Month'] + 1, rows.length, 1).setNumberFormat('@');
  sheet.getRange(start, 1, rows.length, HEADERS.length).setValues(rows);
  sheet.getRange(start, COL['Include'] + 1, rows.length, 1).insertCheckboxes();
}

function buildRow_(msg, cfg, rules) {
  var headers = {};
  (msg.payload.headers || []).forEach(function (h) { headers[h.name.toLowerCase()] = h.value; });
  var from = headers['from'] || '';
  var subject = headers['subject'] || '';
  var parts = collectParts_(msg.payload);
  var text = parts.html ? htmlToText(parts.html) : (parts.text || msg.snippet || '');
  var date = new Date(Number(msg.internalDate));

  var parsed = parseReceipt({
    from: from, subject: subject, text: text,
    attachments: parts.attachments, defaultCurrency: cfg.DEFAULT_CURRENCY || 'SGD'
  }, rules);
  if (!parsed) return null; // not a receipt
  applyShopBack_(parsed, from, text, rules);
  if (parsed.amount == null && parsed.type !== 'Cancellation') {
    var found = findMissingAmount_(msg.id, parts, text, subject, cfg.DEFAULT_CURRENCY || 'SGD');
    parsed.flags = stripAmountFlags_(parsed.flags.join('; ')).split('; ').filter(String);
    if (found) {
      parsed.amount = parsed.type === 'Refund' && found.amount > 0 ? -found.amount : found.amount;
      parsed.currency = found.currency;
      parsed.flags.unshift(found.note);
    } else {
      parsed.flags.unshift(NO_AMOUNT_FLAG);
    }
  }

  var sgd = toSgd(parsed.amount, parsed.currency, cfg);
  var flags = parsed.flags.slice();
  // Every receipt counts unless it is an investment/transfer or an amount that looks misread.
  var include = parsed.type !== 'Cancellation';
  if (parsed.amount != null && sgd == null) flags.push('no FX rate for ' + parsed.currency);
  else if (parsed.currency && parsed.currency !== 'SGD') flags.push('SGD is approximate (Config FX rate)');
  var cap = Number(cfg.MAX_AMOUNT_SGD) || 20000;
  if (sgd != null && Math.abs(sgd) > cap) {
    flags.unshift('amount over S$' + cap + ' looks wrong — please check');
    include = false;
  }
  if (parsed.category === INVESTMENT_CATEGORY) {
    flags.push('investment or transfer — not spending, left out of totals');
    include = false;
  }

  if (parsed.type === 'Prepayment') flags.push(PREPAY_FLAG);
  var tz = Session.getScriptTimeZone();
  return [
    date,
    Number(Utilities.formatDate(date, tz, 'yyyy')),
    Utilities.formatDate(date, tz, 'MM-MMM'),
    parsed.merchant,
    parsed.category,
    parsed.type,
    parsed.currency || '',
    parsed.amount == null ? '' : parsed.amount,
    sgd == null ? '' : Math.round(sgd * 100) / 100,
    include,
    flags.join('; '),
    subject,
    from,
    parts.attachments.join(', '),
    'https://mail.google.com/mail/u/0/#all/' + msg.id,
    msg.id
  ];
}

function collectParts_(payload) {
  var out = { html: '', text: '', attachments: [], pdfs: [] };
  (function walk(p) {
    if (!p) return;
    if (p.filename) {
      out.attachments.push(p.filename);
      if (/\.pdf$/i.test(p.filename) && p.body) out.pdfs.push({ name: p.filename, id: p.body.attachmentId, data: p.body.data });
    }
    else if (p.body && p.body.data) {
      var s = decodeBody_(p.body.data);
      if (p.mimeType === 'text/html' && !out.html) out.html = s;
      else if (p.mimeType === 'text/plain' && !out.text) out.text = s;
    }
    (p.parts || []).forEach(walk);
  })(payload);
  return out;
}

function decodeBody_(data) {
  try {
    if (Array.isArray(data)) return Utilities.newBlob(data).getDataAsString('UTF-8');
    var s = String(data).replace(/[\s=]/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    while (s.length % 4) s += '=';
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(s)).getDataAsString('UTF-8');
  } catch (e) {
    return '';
  }
}

// ─────────────────────── Parsing & classification (pure) ───────────────────────
// These functions have no Apps Script dependencies, so they can be unit-tested.

function htmlToText(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/(td|th|span|strong|b)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&(apos|#39);/gi, "'")
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/[͏​-‍⁠﻿]/g, '')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

var CUR_SYMBOLS = {
  'S$': 'SGD', 'SGD': 'SGD', 'US$': 'USD', 'USD': 'USD', 'A$': 'AUD', 'AUD': 'AUD',
  'HK$': 'HKD', 'HKD': 'HKD', '€': 'EUR', 'EUR': 'EUR', '£': 'GBP', 'GBP': 'GBP',
  'RM': 'MYR', 'MYR': 'MYR', '¥': 'JPY', 'JPY': 'JPY', 'THB': 'THB', '฿': 'THB',
  'IDR': 'IDR', 'Rp': 'IDR', 'CNY': 'CNY', 'RMB': 'CNY'
};
var CUR_PREFIX = '(S\\$|US\\$|A\\$|HK\\$|SGD|USD|AUD|HKD|EUR|GBP|MYR|JPY|THB|IDR|CNY|RMB|RM|Rp|€|£|¥|฿|\\$)';
// A number: "1,234.56" or up to 7 plain digits, never part of a longer
// digit run (so order, tracking and account numbers are not read as money).
var NUM = '(-?\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?(?![\\d,])|-?\\d{1,7}(?:\\.\\d{1,2})?(?![\\d.,]\\d|\\d))';
var CUR_SUFFIX = '(SGD|USD|AUD|HKD|EUR|GBP|MYR|JPY|THB|IDR|CNY|€|£)(?![A-Za-z])';
// The currency must not be glued to letters or digits before it: "LZSGD1015768416"
// is a Lazada tracking number, not SGD 1,015,768,416.
var MONEY_RE = new RegExp('(?<![A-Za-z0-9])' + CUR_PREFIX + '\\s?' + NUM + '|(?<![\\d.,])' + NUM + '\\s?' + CUR_SUFFIX, 'g');

function readMoney_(m, defaultCurrency) {
  var sym = m[1] || m[4];
  var num = m[2] || m[3];
  var bare = sym === '$';
  var cur = bare ? defaultCurrency : CUR_SYMBOLS[sym] || defaultCurrency;
  // "$10.00 SGD": a code right after the number settles a bare "$".
  var after = m.input ? m.input.substr(m.index + m[0].length, 5) : '';
  var code = after.match(/^\s?(SGD|USD|AUD|HKD|CAD|NZD)\b/);
  if (bare && code) { cur = code[1]; bare = false; }
  return { amount: Number(num.replace(/,/g, '')), currency: cur, bare: bare };
}

// European format, only next to a euro sign or code: "2.750,00 €", "€ 36,09".
var EU_MONEY_RE = /(?:(€|EUR)\s?(\d{1,3}(?:\.\d{3})*,\d{2})|(\d{1,3}(?:\.\d{3})*,\d{2})\s?(€|EUR))(?![\d])/;

function readEuMoney_(m) {
  var num = (m[2] || m[3]).replace(/\./g, '').replace(',', '.');
  return { amount: Number(num), currency: 'EUR', bare: false };
}

// Labels in priority order. "Charged S$…" wins because it is the converted
// amount actually billed when the receipt is in a foreign currency.
var TOTAL_LABELS = [
  /charged\s+(?=(?:S\$|SGD))/i,
  /amount deducted/i, /total paid/i, /total fee charged/i, /total amount debited/i, /amount debited/i, /transaction amount/i, /payable invoice amount/i, /amount paid/i, /total charged/i,
  /amount charged/i, /grand total/i, /total amount/i, /order total/i,
  /price now/i, // Agoda: "Price Now RM 100.00"
  /final price/i, // airlines: "Final price SGD 1,234.50" (a re-issued booking shows 0.00 with no currency and is skipped)
  /\btotale\b(?!\s*parziale)/i, // Italian: "Totale (IVA inclusa) : 2.750,00 €
  /payment amount/i, /amount due/i, /total due/i, /you paid/i, /refund(?:ed)? amount/i,
  /\bbill for \d{8}\b/i, // Circles.Life: "your June bill for 8xxxxxxx $9.7 Paid from your wallet"
  /(?:visa|mastercard|amex|card)[^\n$]{0,12}[•*x]{2,}\s?\d{4}[^\n$]{0,20}/i, // Apple: "Visa •••• 1234 (Apple Pay) $9.99"
  /(?<!sub)(?<!sub )(?<!sous-)(?<!sous )total\b(?! savings| discount)/i,
  /(?<![a-z] )\bamount\s*:/i, // bank alerts: "Amount: SGD12.34"
  /\bamount(?=\s*\|?\s*(?:S\$|SGD|\$)\s?\d)/i // SP utilities: "Amount $50.00"
];

// Miles and points are never money (award bookings: "KrisFlyer miles redeemed 34,850 miles",
// "Total miles 34,850" right above an "SGD" column header, which read as SGD 34,850).
var MILES_RES = [
  /\b(?:total\s+)?(?:krisflyer\s+|asia\s+)?(?:miles|points|avios)(?:\s+(?:redeemed|used|deducted))?\s*:?\s*\|?\s*\d[\d,.]*/gi,
  /\d[\d,.]*\s*(?:krisflyer\s+)?(?:miles|points|avios)\b/gi
];
// "Total cost" is the cash paid on an award booking. Its currency can sit in a column header above it:
// "JPY | Airport/Government taxes 12,600 | Total cost 12,600".
var TOTAL_COST_RE = /\btotal cost\s*:?\s*\|?\s*/gi;
var CUR_CODE_RE = /\b(SGD|USD|AUD|HKD|EUR|GBP|MYR|JPY|THB|IDR|CNY)\b/g;

function stripMiles_(t) {
  MILES_RES.forEach(function (re) { t = t.replace(re, ' '); });
  return t;
}

function totalCostAmount_(t, defaultCurrency) {
  var m;
  TOTAL_COST_RE.lastIndex = 0;
  while ((m = TOTAL_COST_RE.exec(t))) {
    var after = t.substr(m.index + m[0].length, 40);
    MONEY_RE.lastIndex = 0;
    var mm = MONEY_RE.exec(after);
    if (mm && mm.index === 0) return readMoney_(mm, defaultCurrency);
    var bare = after.match(/^(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:\.\d{1,2})?)(?![\d,.])/);
    if (!bare) continue;
    // Currency from the nearest code before the line (the column header).
    var before = t.substr(Math.max(0, m.index - 200), Math.min(200, m.index)), c, cur = null;
    CUR_CODE_RE.lastIndex = 0;
    while ((c = CUR_CODE_RE.exec(before))) cur = c[1];
    if (cur) return { amount: Number(bare[1].replace(/,/g, '')), currency: cur, bare: false };
  }
  return null;
}

function extractAmount(text, subject, defaultCurrency) {
  var t = stripMiles_(String(text || ''));
  var tc = totalCostAmount_(t, defaultCurrency);
  if (tc) { tc.confidence = 'high'; return tc; }
  for (var i = 0; i < TOTAL_LABELS.length; i++) {
    var re = new RegExp(TOTAL_LABELS[i].source, 'gi');
    var m;
    while ((m = re.exec(t))) {
      var window_ = t.substr(m.index + m[0].length, 60);
      MONEY_RE.lastIndex = 0;
      var mm = MONEY_RE.exec(window_);
      var eu = mm ? null : EU_MONEY_RE.exec(window_);
      if (mm || eu) {
        var r = mm ? readMoney_(mm, defaultCurrency) : readEuMoney_(eu);
        if (r.amount !== 0 || i < TOTAL_LABELS.length - 1) {
          r.confidence = 'high';
          return r;
        }
      }
    }
  }
  // Subject line, e.g. "Your ShopBack Pay receipt - $20.00"
  MONEY_RE.lastIndex = 0;
  var sm = MONEY_RE.exec(subject || '');
  if (sm) { var s = readMoney_(sm, defaultCurrency); s.confidence = 'medium'; return s; }
  // No labelled total. Do not guess: report the largest figure only as a hint.
  var best = null, x;
  MONEY_RE.lastIndex = 0;
  while ((x = MONEY_RE.exec(t))) {
    var c = readMoney_(x, defaultCurrency);
    if (!best || Math.abs(c.amount) > Math.abs(best.amount)) best = c;
  }
  if (best) best.confidence = 'low';
  return best;
}

var INVESTMENT_CATEGORY = 'Investments & Transfers';
// Money moved to your own investments or accounts is not spending, whatever the Rules tab says.
var INVESTMENT_RE = /\bendowus\b|\bmoomoo\b|\bfutu\b|\bsyfe\b|\bstashaway\b|tiger ?brokers|interactive brokers|\bibkr\b|\bsaxo\b|\bwebull\b|digiportfolio|savings bonds|government securities|treasury bill|\bt-bill|\bsrs\b|currency exchange|fund(?:s)? transfer|investment (?:today|updated|processed)|we received your deposit|deposit failed|payment to another bank'?s card|credit card bill payment/i;
// Notices that mention prices but are not a payment.
var NOT_A_RECEIPT_RE = /delivery is expected|out for delivery|has been shipped|is expiring|will renew|launch|non-receipt claim|request is in progress|price drop|back in stock|almost time for your trip|welcome back/i;
// Shipping and delivery notices repeat the price of an order that was already
// counted from its order or payment email (Shopee "payment confirmed" →
// "has been delivered", Lazada "order is confirmed" → "items have been delivered",
// Amazon "Ordered:" → "Dispatched:"). Counting both doubles the spend.
var SHIPPING_NOTICE_RE = /ha(?:s|ve) been (?:delivered|shipped|dispatched)|out for delivery|^\s*(?:dispatched|shipped|delivered)\s*:|delivery (?:estimate|is expected)|order (?:was |has been )?shipped|order is on (?:its|the) way|disponibile in boutique|disponible en boutique|ready for (?:pick-?up|collection)/i;
var RECEIPT_SUBJECT_RE = /receipt|invoice|payment|paid|order|charged|bill|refund|purchase|transaction|deducted|debited|top.?up/i;

function detectType(subject, text) {
  var s = String(text).slice(0, 600).toLowerCase();
  if (/refund|reversal/.test(subject.toLowerCase()) ||
      /refund (?:has been |was )?(?:processed|issued|completed)|we(?:'ve| have) refunded/.test(s)) return 'Refund';
  if (/(?:order|booking).{0,40}(?:has been |was )?cancell?ed/.test(subject.toLowerCase())) return 'Refund';
  if (/prepayment|pre-payment|deposit/.test(subject.toLowerCase())) return 'Prepayment';
  if (/invoice/.test(subject.toLowerCase())) return 'Invoice';
  return 'Receipt';
}

function senderParts(from) {
  var m = String(from).match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  var name = m ? m[1].trim() : '';
  var email = (m ? m[2] : from).trim().toLowerCase();
  var domain = email.split('@')[1] || '';
  return { name: name, email: email, domain: domain };
}

function isProcessor(domain) {
  return PROCESSOR_DOMAINS.some(function (p) { return domain.indexOf(p) !== -1; });
}

var BANKS = { 'dbs.com': 'DBS', 'posb.com.sg': 'POSB', 'ocbc.com': 'OCBC', 'uob.com.sg': 'UOB',
  'citibank': 'Citibank', 'hsbc': 'HSBC', 'sc.com': 'Standard Chartered', 'trustbank.sg': 'Trust Bank',
  'gxs.com.sg': 'GXS', 'maribank': 'MariBank', 'youtrip': 'YouTrip', 'revolut': 'Revolut', 'wise.com': 'Wise' };

function bankName_(domain) {
  for (var k in BANKS) if (domain.indexOf(k) !== -1) return BANKS[k];
  return '';
}

function merchantName(from, subject, text) {
  var sp = senderParts(from);
  if (sp.name.indexOf('@') !== -1) sp.name = ''; // "ibanking.alert@dbs.com" <ibanking.alert@dbs.com>
  var bank = bankName_(sp.domain);
  if (bank) {
    // Card and PayNow alerts name the payee: "To: GRAB*1234" or "at FAIRPRICE on 01 Nov".
    var t = String(text || '');
    var payee = t.match(/\b(?:to|merchant|payee)\s*:\s*([^\n]{2,40})/i) ||
      t.match(/\bat\s+([A-Z0-9][A-Z0-9 &'*.\-]{2,40}?)\s+on\s+\d/);
    return payee ? tidy_(payee[1]) + ' (' + bank + ')' : bank;
  }
  var fromSubject = String(subject).match(/(?:receipt|payment|invoice)\s+(?:from|to)\s+(.+?)(?:\s+#|\s*\[|\.{2,}|\.$|$)/i);
  var onBehalf = ON_BEHALF_DOMAINS.some(function (p) { return sp.domain.indexOf(p) !== -1; });
  if (fromSubject && (onBehalf || !sp.name)) return tidy_(fromSubject[1]);
  if (sp.name && !/^(no.?reply|noreply|do.?not.?reply|receipts?|invoice|billing|support|hello|info|service)$/i.test(sp.name)) return tidy_(sp.name);
  if (fromSubject) return tidy_(fromSubject[1]);
  // Fall back to the sender domain, e.g. "tada.global" → "Tada"
  var core = sp.domain.replace(/^(mail|email|info|e|em|news|notify|notifications?)\./, '').split('.')[0] || sp.email;
  return core.charAt(0).toUpperCase() + core.slice(1);
}

function tidy_(s) { return String(s).replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim(); }

function classify(fields, rules) {
  for (var i = 0; i < rules.length; i++) {
    var r = rules[i];
    var hay = r.field === 'from' ? fields.from
      : r.field === 'subject' ? fields.subject
      : r.field === 'body' ? fields.body
      : fields.from + '\n' + fields.subject + '\n' + fields.body;
    if (r.test(hay)) return r.category;
  }
  return 'Uncategorised';
}

function compileRules(rows) {
  return rows.filter(function (r) { return r[0] && r[2]; }).map(function (r) {
    var pat = String(r[0]).trim();
    var re = /^\/.*\/[a-z]*$/.test(pat)
      ? new RegExp(pat.slice(1, pat.lastIndexOf('/')), 'i')
      : new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    return { field: String(r[1] || 'any').toLowerCase(), category: String(r[2]).trim(),
      test: function (s) { return re.test(s || ''); } };
  });
}

// Merchants the Rules tab does not know yet. Only used when the Rules tab finds no category.
var BUILTIN_CATEGORIES = [
  [/lufthansa|swiss\.com|austrian\.com|brusselsairlines|flixbus|qmiles|qatarairways|flying ?blue|klm\.com|turkishairlines|cathaypacific/i, 'Travel'],
  [/steampowered\.com/i, 'Gaming'],
  [/bolt\.eu/i, 'Transport']
];
// Steam game titles can contain words the Rules tab reads as Travel or Health, so the sender decides.
var SENDER_CATEGORIES = [[/steampowered\.com/i, 'Gaming'], [/@(?:receipts[\w-]*\.)?bolt\.eu|receipts[\w-]*@bolt\.eu/i, 'Transport']];
// Spending abroad counts as Travel (owner's rule): a taxi, meal or grocery paid in another currency.
var ABROAD_TO_TRAVEL = { 'Transport': true, 'Food & Dining': true, 'Groceries': true };
// Uber sends a second receipt for the same ride when you tip: "Total €12.00 · Trip fare €11.00 · Tips €1.00".
var UBER_TIP_RE = /thanks for tipping/i;
var UBER_TIP_AMOUNT_RE = /\btips?\s*\|?\s*(€|£|S\$|US\$|A\$|\$|EUR|GBP|SGD|USD|AUD)\s?(\d{1,4}(?:[.,]\d{2})?)/i;
// "Agoda has cancelled your booking -- Booking ID: 123", "Cancelled Agoda Booking ID 123"
var BOOKING_CANCEL_RE = /cancell?ed (?:your |agoda )?booking|booking (?:has been |was )?cancell?ed/i;

/** Returns null when the email does not look like a receipt. */
function parseReceipt(input, rules) {
  var flags = [];
  if (BOOKING_CANCEL_RE.test(input.subject) && bookingRefs_(input.subject).length) {
    // Kept as a marker row (no amount) so markBookingGroups_ can leave the booking out of totals.
    return {
      merchant: merchantName(input.from, input.subject, input.text),
      category: classify({ from: input.from, subject: input.subject, body: String(input.text).slice(0, 3000) }, rules),
      type: 'Cancellation', amount: null, currency: '',
      flags: ['booking cancelled — the booking is left out of totals']
    };
  }
  if (SHIPPING_NOTICE_RE.test(input.subject) && !/receipt|invoice/i.test(input.subject)) return null;
  var amt = extractAmount(input.text, input.subject, input.defaultCurrency);
  var hasAttachment = (input.attachments || []).some(function (f) { return /\.pdf$/i.test(f); });
  if (amt && amt.confidence === 'low') {
    // A figure without a "Total"/"Amount" label is a hint, never stored as the amount.
    var hint = amt;
    amt = null;
    if (!hasAttachment && (NOT_A_RECEIPT_RE.test(input.subject) || !RECEIPT_SUBJECT_RE.test(input.subject))) return null;
    flags.push('no labelled amount found — check email (largest figure: ' + hint.currency + ' ' + hint.amount + ')');
  }
  if (!amt && !hasAttachment && !flags.length) return null;
  if (!amt && hasAttachment) flags.push('amount only in PDF — check attachment');
  if (amt && amt.bare && !/\bGST\b|singapore|S\$/i.test(input.text)) flags.push('assumed ' + amt.currency + ' for "$"');

  if (amt && /uber\.com/i.test(input.from) && UBER_TIP_RE.test(input.text)) {
    // Count only the tip: the fare is already counted from the first receipt for this ride.
    var tip = String(input.text).match(UBER_TIP_AMOUNT_RE);
    if (tip) {
      amt = { amount: Number(tip[2].replace(',', '.')), currency: CUR_SYMBOLS[tip[1].toUpperCase()] || CUR_SYMBOLS[tip[1]] || amt.currency, bare: false };
      flags.push('tip added after the ride — only the tip is counted here, the fare is in the ride receipt');
    }
  }
  var type = detectType(input.subject, input.text);
  var amount = amt ? amt.amount : null;
  if (type === 'Refund' && amount > 0) amount = -amount;

  var sp = senderParts(input.from);
  var category = INVESTMENT_RE.test(input.from + '\n' + input.subject)
    ? INVESTMENT_CATEGORY
    : classify({ from: input.from, subject: input.subject, body: String(input.text).slice(0, 3000) }, rules);
  if (category === 'Uncategorised') {
    for (var b = 0; b < BUILTIN_CATEGORIES.length; b++) {
      if (BUILTIN_CATEGORIES[b][0].test(input.from + '\n' + input.subject)) { category = BUILTIN_CATEGORIES[b][1]; break; }
    }
  }
  for (var sc = 0; sc < SENDER_CATEGORIES.length; sc++) {
    if (SENDER_CATEGORIES[sc][0].test(input.from)) { category = SENDER_CATEGORIES[sc][1]; break; }
  }
  if (ABROAD_TO_TRAVEL[category] && amt && amt.currency && amt.currency !== 'SGD' && !amt.bare) category = 'Travel';
  if (category === 'Uncategorised') flags.push('needs category');
  if (isProcessor(sp.domain)) flags.push('via ' + sp.domain);

  return {
    merchant: merchantName(input.from, input.subject, input.text),
    category: category, type: type, amount: amount,
    currency: amt ? amt.currency : '', flags: flags
  };
}

function toSgd(amount, currency, cfg) {
  if (amount == null || amount === '') return null;
  if (!currency || currency === 'SGD') return amount;
  var rate = Number(cfg['FX_' + currency]);
  return rate ? amount * rate : null;
}

// ─────────────────────────── Duplicates & summary ───────────────────────────

/**
 * A payment app (ShopBack Pay, PayPal…) often emails its own receipt for the
 * same purchase the merchant already sent. When two rows share the SGD amount
 * within 1 day and one is from a payment processor, the processor row is
 * unticked from "Include" and flagged, so totals don't double count.
 */
function markDuplicates_() {
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  if (sheet.getLastRow() < 3) return;
  var rng = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length);
  var rows = rng.getValues();
  var changed = false;
  for (var i = 0; i < rows.length; i++) {
    var a = rows[i];
    if (!/via /.test(a[COL['Flags']]) || /duplicate/.test(a[COL['Flags']])) continue;
    for (var j = 0; j < rows.length; j++) {
      if (i === j) continue;
      var b = rows[j];
      if (/via /.test(b[COL['Flags']])) continue;
      if (a[COL['Amount (SGD)']] === '' || a[COL['Amount (SGD)']] !== b[COL['Amount (SGD)']]) continue;
      if (Math.abs(new Date(a[COL['Date']]) - new Date(b[COL['Date']])) > 86400000) continue;
      a[COL['Include']] = false;
      a[COL['Flags']] = (a[COL['Flags']] ? a[COL['Flags']] + '; ' : '') + 'likely duplicate of ' + b[COL['Merchant']] + ' receipt';
      changed = true;
      break;
    }
  }
  if (changed) rng.setValues(rows);
  markBookingGroups_();
}

/**
 * Booking references in a subject: "Booking ID: 1234567890", "Booking ID: 1111111111,1111111112",
 * "for booking 9999999999" (car rental), "#5555555555", and airline PNRs such as "ABC123".
 */
function bookingRefs_(subject) {
  var s = String(subject || ''), refs = [], m;
  var id = s.match(/booking\s*id\s*:?\s*#?\s*([\d,\s]{6,})/i);
  if (id) id[1].split(/[,\s]+/).forEach(function (x) { if (x.length >= 6) refs.push(x); });
  var forBooking = s.match(/\bfor booking\s+(\d{6,})/i);
  if (forBooking) refs.push(forBooking[1]);
  if (/booking|reservation|itinerary/i.test(s)) {
    var hash = s.match(/#\s?(\d{6,})/);
    if (hash) refs.push(hash[1]);
    var pnr = /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6}\b/g;
    while ((m = pnr.exec(s))) refs.push(m[0]);
  }
  return refs.filter(function (x, i) { return refs.indexOf(x) === i; });
}

var SAME_BOOKING_FLAG = 'earlier email for the same booking — counted once, from the latest one';
var CANCELLED_FLAG = 'booking was cancelled — left out of totals';

/**
 * Emails about one booking (confirmation, re-sent confirmation, prepayment, final
 * invoice, customer receipt) are counted once, from the latest email with an amount.
 * A cancelled booking is left out entirely. Rows already flagged are never touched
 * again, so ticking one back in by hand sticks.
 */
function markBookingGroupsInRows_(rows) {
  var groupOf = {}, groups = [], changed = false;
  rows.forEach(function (r, i) {
    var refs = bookingRefs_(r[COL['Subject']]);
    if (!refs.length) return;
    var g = null;
    refs.forEach(function (ref) { if (groupOf[ref] != null && g == null) g = groupOf[ref]; });
    if (g == null) { g = groups.length; groups.push([]); }
    refs.forEach(function (ref) { groupOf[ref] = g; });
    groups[g].push(i);
  });
  groups.forEach(function (idx) {
    if (idx.length < 2) return;
    var cancelled = idx.some(function (i) { return rows[i][COL['Type']] === 'Cancellation'; });
    var priced = idx.filter(function (i) {
      return rows[i][COL['Type']] !== 'Cancellation' && rows[i][COL['Amount (SGD)']] !== '' && rows[i][COL['Amount (SGD)']] != null;
    });
    // Keep the email that covers the most bookings (a return-trip confirmation beats a
    // later re-send for one leg), and among those the latest.
    var nRefs = function (i) { return bookingRefs_(rows[i][COL['Subject']]).length; };
    var keep = null;
    if (!cancelled) priced.forEach(function (i) {
      if (keep == null || nRefs(i) > nRefs(keep) ||
          (nRefs(i) === nRefs(keep) && new Date(rows[i][COL['Date']]) >= new Date(rows[keep][COL['Date']]))) keep = i;
    });
    priced.forEach(function (i) {
      if (i === keep) return;
      var f = String(rows[i][COL['Flags']] || '');
      if (f.indexOf(SAME_BOOKING_FLAG) !== -1 || f.indexOf(CANCELLED_FLAG) !== -1) return;
      rows[i][COL['Include']] = false;
      rows[i][COL['Flags']] = (f ? f + '; ' : '') + (cancelled ? CANCELLED_FLAG : SAME_BOOKING_FLAG);
      changed = true;
    });
  });
  return changed;
}

/**
 * Re-decides which email of a booking is counted, using the current rule (the email
 * covering the most bookings wins). Rows you ticked back in by hand are left alone.
 */
function regroupBookingsInRows_(rows) {
  rows.forEach(function (r) {
    var f = String(r[COL['Flags']] || '');
    if (f.indexOf(SAME_BOOKING_FLAG) === -1 || r[COL['Include']] !== false) return;
    r[COL['Flags']] = f.split('; ').filter(function (x) { return x !== SAME_BOOKING_FLAG; }).join('; ');
    r[COL['Include']] = true;
  });
  markBookingGroupsInRows_(rows);
}

function regroupBookings_() {
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  if (sheet.getLastRow() < 3) return;
  var n = sheet.getLastRow() - 1;
  var rows = sheet.getRange(2, 1, n, HEADERS.length).getValues();
  regroupBookingsInRows_(rows);
  // Only the Include and Flags columns are written back (they sit side by side).
  sheet.getRange(2, COL['Include'] + 1, n, 2).setValues(rows.map(function (r) { return [r[COL['Include']], r[COL['Flags']]]; }));
}

function markBookingGroups_() {
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  if (sheet.getLastRow() < 3) return;
  var rng = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length);
  var rows = rng.getValues();
  if (markBookingGroupsInRows_(rows)) rng.setValues(rows);
}

/** Applies SENDER_CATEGORIES (e.g. Steam → Gaming) to rows already in the sheet. */
function moveSenderCategories_() {
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  if (sheet.getLastRow() < 2) return 0;
  var n = sheet.getLastRow() - 1;
  var cats = sheet.getRange(2, COL['Category'] + 1, n, 1).getValues();
  var froms = sheet.getRange(2, COL['From'] + 1, n, 1).getValues();
  var moved = 0;
  for (var i = 0; i < n; i++) {
    for (var k = 0; k < SENDER_CATEGORIES.length; k++) {
      if (!SENDER_CATEGORIES[k][0].test(String(froms[i][0]))) continue;
      if (cats[i][0] !== SENDER_CATEGORIES[k][1]) { cats[i][0] = SENDER_CATEGORIES[k][1]; moved++; }
      break;
    }
  }
  if (moved) sheet.getRange(2, COL['Category'] + 1, n, 1).setValues(cats);
  return moved;
}

function rebuildSummary() {
  var ss = getSs_();
  var data = getReceiptRows_();
  var cats = {}, ym = {}, years = {};
  data.forEach(function (r) {
    if (!r.include || r.sgd === '' || r.sgd == null) return;
    cats[r.category] = true;
    var key = r.year + ' ' + r.month;
    ym[key] = ym[key] || {}; ym[key][r.category] = (ym[key][r.category] || 0) + r.sgd;
    years[r.year] = years[r.year] || {}; years[r.year][r.category] = (years[r.year][r.category] || 0) + r.sgd;
  });
  var catList = Object.keys(cats).sort();
  var out = [['Year / Month'].concat(catList, ['Total (SGD)'])];
  function line(label, obj) {
    var total = 0;
    var cells = catList.map(function (c) { var v = obj[c] || 0; total += v; return round2_(v); });
    return [label].concat(cells, [round2_(total)]);
  }
  Object.keys(years).sort().reverse().forEach(function (y) {
    out.push(line(y + ' — full year', years[y]));
    Object.keys(ym).filter(function (k) { return k.indexOf(y + ' ') === 0; }).sort().reverse()
      .forEach(function (k) { out.push(line('   ' + k.replace(/^\d{4} \d{2}-/, '') + ' ' + y, ym[k])); });
    out.push(new Array(catList.length + 2).join('|').split('|'));
  });
  var sh = ss.getSheetByName(SHEET_SUMMARY) || ss.insertSheet(SHEET_SUMMARY);
  sh.clear();
  sh.getRange(1, 1, out.length, out[0].length).setValues(out);
  sh.getRange(1, 1, 1, out[0].length).setFontWeight('bold');
  sh.setFrozenRows(1); sh.setFrozenColumns(1);
  out.forEach(function (r, i) { if (/full year/.test(r[0])) sh.getRange(i + 1, 1, 1, r.length).setFontWeight('bold').setBackground('#eef2f7'); });
  sh.getRange(2, 2, Math.max(out.length - 1, 1), catList.length + 1).setNumberFormat('#,##0.00');
}

function reclassifyUncategorised() {
  var rules = readRules_();
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  if (sheet.getLastRow() < 2) return;
  var rng = sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length);
  var rows = rng.getValues(), n = 0;
  rows.forEach(function (r) {
    if (r[COL['Category']] !== 'Uncategorised') return;
    var c = classify({ from: r[COL['From']], subject: r[COL['Subject']], body: String(r[COL['Merchant']] || '') }, rules);
    if (c !== 'Uncategorised') {
      r[COL['Category']] = c;
      r[COL['Flags']] = String(r[COL['Flags']]).replace(/;?\s*needs category/, '');
      n++;
    }
  });
  rng.setValues(rows);
  rebuildSummary();
  toast_(n + ' rows re-classified.');
}

/**
 * ▶ Run once after updating the code. Re-reads every email already in the
 * Receipts tab with the new parser and rewrites Amount, SGD, Include, Flags,
 * Merchant, Year and Month. A Category you changed by hand is kept.
 * Rows that turn out not to be receipts are unticked and flagged
 * "not a receipt — safe to delete". Large sheets continue in the background.
 */
/**
 * ▶ Run once after the 3 Dec 2026 update. Re-reads award (miles) bookings and any row whose
 * amount was flagged as looking wrong, so the cash paid ("Total cost") replaces a miles figure.
 * Your category and Include choices on other rows are not touched.
 */
function fixAwardBookings() { withLock_('fixAwardBookings', fixAwardBookingsLocked_); }

var AWARD_SUBJECT_RE = /redemption|award (?:booking|ticket)|miles|krisflyer|avios|points booking/i;

function fixAwardBookingsLocked_() {
  deleteTriggers_('fixAwardBookings');
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  var n = sheet.getLastRow() - 1;
  if (n < 1) return;
  var cfg = readConfig_(), rules = readRules_();
  var rng = sheet.getRange(2, 1, n, HEADERS.length);
  var rows = rng.getValues(), fixed = [];
  rows.forEach(function (r) {
    var id = r[COL['Message ID']];
    if (!id) return;
    var flags = String(r[COL['Flags']] || '');
    if (!AWARD_SUBJECT_RE.test(String(r[COL['Subject']])) && flags.indexOf('looks wrong') === -1) return;
    var fresh;
    try { fresh = buildRow_(Gmail.Users.Messages.get('me', id, { format: 'full' }), cfg, rules); } catch (e) { return; }
    if (!fresh || fresh[COL['Amount']] === r[COL['Amount']] && fresh[COL['Currency']] === r[COL['Currency']]) return;
    ['Currency', 'Amount', 'Amount (SGD)', 'Include', 'Flags'].forEach(function (h) { r[COL[h]] = fresh[COL[h]]; });
    fixed.push(r[COL['Subject']] + ': ' + fresh[COL['Currency']] + ' ' + fresh[COL['Amount']]);
  });
  if (fixed.length) {
    // Only the Currency…Flags columns are written back.
    var c0 = COL['Currency'];
    sheet.getRange(2, c0 + 1, n, COL['Flags'] - c0 + 1)
      .setValues(rows.map(function (r) { return r.slice(c0, COL['Flags'] + 1); }));
    rebuildSummary();
  }
  Logger.log('Award bookings fixed: ' + fixed.length + '\n' + fixed.join('\n'));
  toast_('Fixed ' + fixed.length + ' award booking rows.');
}

function repairExistingRows(e) {
  // Run by hand (no trigger event): start again from the first row.
  if (!e) {
    PropertiesService.getScriptProperties().deleteProperty('REPAIR_FROM');
    deleteTriggers_('repairExistingRows');
  }
  withLock_('repairExistingRows', repairChunk_);
}

function repairChunk_() {
  var started = Date.now();
  setup();
  var ss = getSs_(), sheet = ss.getSheetByName(SHEET_RECEIPTS);
  var cfg = readConfig_(), rules = readRules_();
  var props = PropertiesService.getScriptProperties();
  var n = sheet.getLastRow() - 1;
  if (n < 1) return;
  if (!cfg.MAX_AMOUNT_SGD) writeConfig_('MAX_AMOUNT_SGD', 20000);
  var rng = sheet.getRange(2, 1, n, HEADERS.length);
  var rows = rng.getValues();
  var from = Number(props.getProperty('REPAIR_FROM') || 0), i, fixed = 0, dropped = 0;
  var windowMs = windowStartEpoch_(cfg, started) * 1000;
  for (i = from; i < rows.length; i++) {
    if (Date.now() - started > MAX_RUNTIME_MS) break;
    var r = rows[i], id = r[COL['Message ID']];
    if (!id) continue;
    // Outside the rolling window: leave the row exactly as it is.
    if (windowMs && new Date(r[COL['Date']]).getTime() < windowMs) continue;
    var fresh = null;
    var subj = String(r[COL['Subject']]);
    if (SHIPPING_NOTICE_RE.test(subj) && !/receipt|invoice/i.test(subj)) {
      // Delivery notice: no need to fetch the email.
      r[COL['Include']] = false;
      r[COL['Flags']] = 'delivery notice — this order is already counted from its order or payment email';
      dropped++;
      continue;
    }
    try { fresh = buildRow_(Gmail.Users.Messages.get('me', id, { format: 'full' }), cfg, rules); }
    catch (e) { continue; } // email deleted or unreadable: leave the row as it is
    if (!fresh) {
      r[COL['Amount']] = ''; r[COL['Amount (SGD)']] = ''; r[COL['Include']] = false;
      r[COL['Flags']] = 'not a receipt — safe to delete this row';
      dropped++;
      continue;
    }
    var keepCat = r[COL['Category']] && r[COL['Category']] !== 'Uncategorised' && fresh[COL['Category']] !== INVESTMENT_CATEGORY;
    ['Year', 'Month', 'Merchant', 'Category', 'Type', 'Currency', 'Amount', 'Amount (SGD)', 'Include', 'Flags']
      .forEach(function (h) {
        if (h === 'Category' && keepCat) return;
        r[COL[h]] = fresh[COL[h]];
      });
    if (keepCat) r[COL['Flags']] = String(r[COL['Flags']]).replace(/;?\s*needs category/, '').replace(/^;\s*/, '');
    fixed++;
  }
  sheet.getRange(2, COL['Month'] + 1, n, 1).setNumberFormat('@');
  rng.setValues(rows);
  if (i < rows.length) {
    props.setProperty('REPAIR_FROM', String(i));
    deleteTriggers_('repairExistingRows');
    ScriptApp.newTrigger('repairExistingRows').timeBased().after(60 * 1000).create();
    toast_('Repaired ' + i + ' of ' + rows.length + ' rows; continuing in a minute…');
    return;
  }
  props.deleteProperty('REPAIR_FROM');
  deleteTriggers_('repairExistingRows');
  markDuplicates_();
  rebuildSummary();
  toast_('Repair done. ' + fixed + ' rows re-read, ' + dropped + ' marked "not a receipt".');
  Logger.log('Repair done. ' + fixed + ' rows re-read, ' + dropped + ' marked not a receipt.');
}

// ───────────────────── Missing amounts, PDFs and ShopBack ─────────────────────

var NO_AMOUNT_FLAG = 'no amount found — type it into Amount';
var PREPAY_FLAG = 'prepayment — counted; untick Include if a final invoice for the same booking is also listed';

function stripAmountFlags_(flags) {
  return String(flags || '')
    .replace(/no labelled amount found[^;]*;?\s*/g, '')
    .replace(/amount only in PDF[^;]*;?\s*/g, '')
    .replace(/prepayment — [^;]*;?\s*/g, '')
    .replace(/no amount found[^;]*;?\s*/g, '')
    .replace(/;\s*$/, '').replace(/^;\s*/, '').trim();
}

/**
 * When the email has no labelled total: read the PDF attachment (Drive converts
 * it to text), then look again at the email. Only a labelled total counts.
 * Returns {amount, currency, note} or null.
 */
function findMissingAmount_(msgId, parts, text, subject, defaultCurrency) {
  // The email's own labelled total wins: PDFs such as insurance policies also list
  // coverage limits ("Total sum insured S$3,000") that look like totals.
  var b = extractAmount(text, subject, defaultCurrency);
  if (b && b.confidence !== 'low' && b.amount) return { amount: b.amount, currency: b.currency, note: 'amount read from email' };
  var pdfText = '';
  for (var i = 0; i < (parts.pdfs || []).length && i < 2; i++) pdfText += '\n' + pdfToText_(msgId, parts.pdfs[i]);
  pdfText = pdfText.split('\n').filter(function (l) { return !/insured|coverage|sum assured|limit|benefit|up to/i.test(l); }).join('\n');
  var a = pdfText ? extractAmount(pdfText, '', defaultCurrency) : null;
  if (a && a.confidence !== 'low' && a.amount) return { amount: a.amount, currency: a.currency, note: 'amount read from PDF' };
  // Never store a guessed amount: without a labelled total the row keeps a blank Amount.
  return null;
}

function pdfToText_(msgId, pdf) {
  var bytes = pdfBytes_(msgId, pdf);
  if (!bytes) return '';
  var blob = Utilities.newBlob(bytes, 'application/pdf', 'receipt-ocr-temp.pdf');
  var meta = { name: 'receipt-ocr-temp', mimeType: 'application/vnd.google-apps.document' };
  // Try a plain conversion first, then OCR. A PDF Drive cannot convert (scanned,
  // password-protected, too large) is skipped and the email is used instead.
  var attempts = [{}, { ocrLanguage: 'en' }];
  for (var i = 0; i < attempts.length; i++) {
    var fileId = null;
    try {
      fileId = Drive.Files.create(meta, blob, attempts[i]).id;
      var t = DocumentApp.openById(fileId).getBody().getText();
      if (t) return t;
    } catch (e) {
      if (i === attempts.length - 1) Logger.log('PDF skipped for ' + msgId + ' (' + (pdf.name || '') + '): ' + e.message + ' — using the email instead');
    } finally {
      if (fileId) { try { Drive.Files.remove(fileId); } catch (e2) {} }
    }
  }
  return '';
}

/** The attachment's bytes, or null if they are not a readable PDF. */
function pdfBytes_(msgId, pdf) {
  try {
    var data = pdf.data;
    if (!data && pdf.id) data = Gmail.Users.Messages.Attachments.get('me', msgId, pdf.id).data;
    if (!data) return null;
    var bytes = Array.isArray(data) || (data && data.length && typeof data !== 'string') ? data : base64Bytes_(String(data));
    if (!isPdf_(bytes)) {
      // Some responses hold the base64 text itself as bytes: decode once more.
      var again = base64Bytes_(Utilities.newBlob(bytes).getDataAsString());
      bytes = again && isPdf_(again) ? again : null;
    }
    if (!bytes) { Logger.log('PDF skipped for ' + msgId + ': attachment is not a PDF'); return null; }
    if (bytes.length > 10 * 1024 * 1024) { Logger.log('PDF skipped for ' + msgId + ': over 10 MB'); return null; }
    return bytes;
  } catch (e) {
    Logger.log('PDF skipped for ' + msgId + ': ' + e.message);
    return null;
  }
}

function base64Bytes_(s) {
  try {
    s = String(s).replace(/[\s]/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    while (s.length % 4) s += '=';
    return Utilities.base64DecodeWebSafe(s);
  } catch (e) { return null; }
}

function isPdf_(b) {
  // "%PDF" may follow a few junk bytes.
  if (!b || !b.length) return false;
  for (var i = 0; i < Math.min(b.length - 3, 1024); i++) {
    if (b[i] === 37 && b[i + 1] === 80 && b[i + 2] === 68 && b[i + 3] === 70) return true;
  }
  return false;
}

/** ShopBack Pay is a payment app: name and categorise the row by the retailer paid. */
function shopBackRetailer_(from, text) {
  if (!/shopback/i.test(String(from))) return '';
  var m = String(text || '').match(/payment you made at\s+([\s\S]{2,80}?)\s+using ShopBack/i);
  return m ? tidy_(m[1]) : '';
}

function applyShopBack_(parsed, from, text, rules) {
  var retailer = shopBackRetailer_(from, text);
  if (!retailer) return;
  parsed.merchant = 'ShopBack · ' + retailer;
  var c = classify({ from: '', subject: retailer, body: '' }, rules);
  if (c !== 'Uncategorised') {
    parsed.category = c;
    parsed.flags = parsed.flags.filter(function (f) { return f !== 'needs category'; });
  }
}

/** Category for an existing row, using the email body when it can be read. */
function classifyRow_(r, rules) {
  var body = '';
  try {
    var msg = Gmail.Users.Messages.get('me', r[COL['Message ID']], { format: 'full' });
    var parts = collectParts_(msg.payload);
    body = (parts.html ? htmlToText(parts.html) : (parts.text || msg.snippet || '')).slice(0, 3000);
  } catch (e) {}
  return classify({ from: r[COL['From']], subject: r[COL['Subject']], body: body }, rules);
}


/**
 * ▶ Run once after updating the code. Puts left-out spending back into totals:
 * fills in missing amounts (from the PDF or the email), ticks Include, and
 * counts prepayments. Investments & transfers, delivery notices, "not a receipt"
 * rows and payment-app duplicates stay left out. Continues in 1-minute chunks.
 */
function fillMissingAmounts(e) {
  if (!e) {
    PropertiesService.getScriptProperties().deleteProperty('FILL_FROM');
    deleteTriggers_('fillMissingAmounts');
  }
  withLock_('fillMissingAmounts', fillChunk_);
}

function fillChunk_() {
  var started = Date.now();
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  var cfg = readConfig_(), props = PropertiesService.getScriptProperties();
  var n = sheet.getLastRow() - 1;
  if (n < 1) return;
  var rng = sheet.getRange(2, 1, n, HEADERS.length);
  var rows = rng.getValues();
  var from = Number(props.getProperty('FILL_FROM') || 0), i, filled = 0, ticked = 0;
  var def = cfg.DEFAULT_CURRENCY || 'SGD', rules = readRules_();
  for (i = from; i < rows.length; i++) {
    if (Date.now() - started > MAX_RUNTIME_MS) break;
    var r = rows[i], flags = String(r[COL['Flags']] || '');
    if (r[COL['Category']] === INVESTMENT_CATEGORY) {
      // A body-text rule once matched "futu" inside "future", tagging Grab rides and
      // shop receipts as investments. Re-classify any that no investment sender explains.
      if (INVESTMENT_RE.test(r[COL['From']] + '\n' + r[COL['Subject']])) continue;
      var c = classifyRow_(r, rules);
      if (c === INVESTMENT_CATEGORY) continue;
      r[COL['Category']] = c;
      flags = String(flags).replace(/;?\s*investment or transfer — not spending, left out of totals/, '').replace(/^;\s*/, '');
      if (c === 'Uncategorised' && !/needs category/.test(flags)) flags += (flags ? '; ' : '') + 'needs category';
      r[COL['Flags']] = flags;
      if (!/likely duplicate|looks wrong|not a receipt|delivery notice/.test(flags)) r[COL['Include']] = true;
      ticked++;
    }
    if (r[COL['Category']] === 'Uncategorised') {
      // Pick up Rules added since the row was scanned (sender and subject only).
      var uc = classify({ from: r[COL['From']], subject: r[COL['Subject']], body: String(r[COL['Merchant']] || '') }, rules);
      if (uc !== 'Uncategorised' && uc !== INVESTMENT_CATEGORY) {
        r[COL['Category']] = uc;
        flags = flags.replace(/;?\s*needs category/, '').replace(/^;\s*/, '');
        r[COL['Flags']] = flags;
      }
    }
    if (r[COL['Category']] !== 'Uncategorised' && /needs category/.test(flags)) {
      flags = flags.replace(/;?\s*needs category/g, '').replace(/^;\s*/, '');
      r[COL['Flags']] = flags;
    }
    if (/delivery notice|not a receipt|likely duplicate|investment or transfer|looks wrong/.test(flags)) continue;
    // Blank amounts, and earlier email-only estimates (a re-run retries the PDF).
    if (r[COL['Amount']] === '' || r[COL['Amount']] == null || /largest figure in (?:email|PDF)\) — please check/.test(flags)) {
      var id = r[COL['Message ID']];
      if (!id) continue;
      var found = null;
      try {
        var msg = Gmail.Users.Messages.get('me', id, { format: 'full' });
        var parts = collectParts_(msg.payload);
        var text = parts.html ? htmlToText(parts.html) : (parts.text || msg.snippet || '');
        found = findMissingAmount_(id, parts, text, String(r[COL['Subject']]), def);
      } catch (err) { Logger.log('Could not read ' + id + ': ' + err); }
      var rest = stripAmountFlags_(flags.replace(/amount (?:estimated|read from)[^;]*;?\s*/g, ''));
      if (found) {
        var amt = r[COL['Type']] === 'Refund' && found.amount > 0 ? -found.amount : found.amount;
        var sgd = toSgd(amt, found.currency, cfg);
        r[COL['Currency']] = found.currency;
        r[COL['Amount']] = amt;
        r[COL['Amount (SGD)']] = sgd == null ? '' : Math.round(sgd * 100) / 100;
        var cap = Number(cfg.MAX_AMOUNT_SGD) || 20000;
        if (sgd != null && Math.abs(sgd) > cap) {
          r[COL['Include']] = false;
          r[COL['Flags']] = 'amount over S$' + cap + ' looks wrong — please check' + (rest ? '; ' + rest : '');
          continue;
        }
        if (found.currency !== 'SGD' && !/approximate/.test(rest)) rest += (rest ? '; ' : '') + 'SGD is approximate (Config FX rate)';
        r[COL['Flags']] = found.note + (rest ? '; ' + rest : '');
        filled++;
      } else {
        // Clear any earlier estimate: a guessed figure is never stored.
        r[COL['Currency']] = ''; r[COL['Amount']] = ''; r[COL['Amount (SGD)']] = '';
        r[COL['Flags']] = NO_AMOUNT_FLAG + (rest ? '; ' + rest : '');
      }
      if (r[COL['Include']] !== true) { r[COL['Include']] = true; ticked++; }
    } else if (r[COL['Include']] !== true) {
      // Has an amount but was left out (e.g. a prepayment): count it.
      r[COL['Include']] = true;
      if (/prepayment/.test(flags)) r[COL['Flags']] = flags.replace(/prepayment — [^;]*/, PREPAY_FLAG);
      ticked++;
    }
  }
  rng.setValues(rows);
  if (i < rows.length) {
    props.setProperty('FILL_FROM', String(i));
    deleteTriggers_('fillMissingAmounts');
    ScriptApp.newTrigger('fillMissingAmounts').timeBased().after(60 * 1000).create();
    toast_('Filled amounts up to row ' + (i + 1) + ' of ' + (rows.length + 1) + '; continuing in a minute…');
    return;
  }
  props.deleteProperty('FILL_FROM');
  deleteTriggers_('fillMissingAmounts');
  markDuplicates_();
  rebuildSummary();
  toast_('Done: missing amounts filled and left-out spending put back in.');
  Logger.log('fillMissingAmounts done (last chunk: ' + filled + ' amounts found, ' + ticked + ' rows ticked).');
}

// ───────────────────────────── Dashboard web app ─────────────────────────────

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Dashboard')
    .setTitle('expenseit dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Called from Dashboard.html via google.script.run. */
function getDashboardData() {
  return JSON.stringify(getReceiptRows_().map(function (r) {
    return { d: r.dateIso, y: r.year, m: r.monthNum, merchant: String(r.merchant || ''), cat: String(r.category),
      type: String(r.type || ''), cur: String(r.currency || ''), amt: Number(r.amount) || 0, sgd: r.sgd, inc: r.include,
      flags: String(r.flags || ''), link: String(r.link || '') };
  }));
}

function getReceiptRows_() {
  var sheet = getSs_().getSheetByName(SHEET_RECEIPTS);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var tz = Session.getScriptTimeZone();
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length).getValues().map(function (r) {
    var d = new Date(r[COL['Date']]);
    // Year and month come from the Date column: the Month cell may have been
    // turned into a date by Sheets ("11-Nov" → 11 November).
    var ok = !isNaN(d);
    var mm = ok ? Number(Utilities.formatDate(d, tz, 'MM')) : Number(String(r[COL['Month']]).slice(0, 2));
    return {
      dateIso: ok ? d.toISOString() : '', year: ok ? Number(Utilities.formatDate(d, tz, 'yyyy')) : Number(r[COL['Year']]),
      month: ok ? Utilities.formatDate(d, tz, 'MM-MMM') : String(r[COL['Month']]), monthNum: mm,
      merchant: r[COL['Merchant']], category: r[COL['Category']] || 'Uncategorised',
      type: r[COL['Type']], currency: r[COL['Currency']], amount: r[COL['Amount']],
      sgd: r[COL['Amount (SGD)']] === '' ? null : Number(r[COL['Amount (SGD)']]),
      include: r[COL['Include']] !== false, flags: r[COL['Flags']], link: r[COL['Gmail link']]
    };
  });
}

// ──────────────────────────────── Helpers ────────────────────────────────

function readConfig_() {
  var sh = getSs_().getSheetByName(SHEET_CONFIG);
  var cfg = {};
  sh.getDataRange().getValues().slice(1).forEach(function (r) { if (r[0]) cfg[r[0]] = r[1]; });
  return cfg;
}

function writeConfig_(key, value) {
  var sh = getSs_().getSheetByName(SHEET_CONFIG);
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (vals[i][0] === key) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  sh.appendRow([key, value, '']);
}

function readRules_() {
  var sh = getSs_().getSheetByName(SHEET_RULES);
  return compileRules(sh.getDataRange().getValues().slice(1));
}

/**
 * Earliest mail to look at, in epoch seconds (0 = no limit): the later of
 * "now minus LOOKBACK_MONTHS" (default 24) and SCAN_AFTER.
 */
function windowStartEpoch_(cfg, nowMs) {
  var months = cfg.LOOKBACK_MONTHS === undefined || cfg.LOOKBACK_MONTHS === '' ? 24 : Number(cfg.LOOKBACK_MONTHS);
  var start = 0;
  if (months > 0) {
    var d = new Date(nowMs);
    d.setMonth(d.getMonth() - months);
    start = Math.floor(d.getTime() / 1000);
  }
  if (cfg.SCAN_AFTER) {
    var fixed = new Date(formatScanAfter_(cfg.SCAN_AFTER));
    if (!isNaN(fixed)) start = Math.max(start, Math.floor(fixed.getTime() / 1000));
  }
  return start;
}

function formatScanAfter_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy/MM/dd');
  return String(v).replace(/-/g, '/');
}

function round2_(n) { return Math.round(n * 100) / 100; }

function toast_(msg) {
  try { getSs_().toast(msg, 'Receipts', 8); } catch (e) { Logger.log(msg); }
}

function scheduleContinuation_() {
  deleteTriggers_('continueScan_');
  ScriptApp.newTrigger('continueScan_').timeBased().after(60 * 1000).create();
}

function installDailyTrigger() {
  deleteTriggers_('scanReceipts');
  ScriptApp.newTrigger('scanReceipts').timeBased().everyDays(1).atHour(6).create();
  toast_('Daily scan scheduled for about 6 AM.');
}

function removeAllTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  toast_('Auto-scan turned off.');
}

function deleteTriggers_(fn) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === fn) ScriptApp.deleteTrigger(t);
  });
}
