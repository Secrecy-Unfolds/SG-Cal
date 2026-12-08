// Bank statement import (0.5.77, A5 part 1, docs/erp-v6-roadmap.md). Any
// bank's CSV export, its columns mapped once per bank account and
// remembered (bank_statement_mappings). Client-safe and pure, so the
// mapping step on the page and the server read a file the same way.

export const DATE_FORMATS = ["DD/MM/YYYY", "YYYY-MM-DD", "MM/DD/YYYY", "DD-MM-YYYY", "DD.MM.YYYY", "DD-MMM-YYYY", "DD MMM YYYY"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

// Which column holds what, by header name. `headerRow` is the row (1 =
// first) with the headers: some banks put a few lines above them.
export type BankCsvMapping = {
  headerRow: number;
  date: string;
  dateFormat: DateFormat;
  description: string;
  reference: string | null;
  amountMode: "single" | "split";
  amount: string | null; // single: money in positive, money out negative
  moneyIn: string | null; // split: credits
  moneyOut: string | null; // split: debits
  balance: string | null;
};

export type StatementLine = {
  lineNo: number; // the row in the file
  date: string; // YYYY-MM-DD
  description: string;
  reference: string;
  amount: number; // money in > 0, money out < 0
  balance: number | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(y: number, m: number, d: number): string | null {
  if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

// A statement's date in the mapped format, as YYYY-MM-DD; null if it isn't
// one. A two-digit year is 20xx.
export function parseStatementDate(text: string, format: DateFormat): string | null {
  const t = text.trim().replace(/\s+/g, " ");
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  let m: RegExpExecArray | null;
  switch (format) {
    case "YYYY-MM-DD":
      m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
      return m ? iso(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    case "DD/MM/YYYY":
      m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(t);
      return m ? iso(year(m[3]), Number(m[2]), Number(m[1])) : null;
    case "MM/DD/YYYY":
      m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(t);
      return m ? iso(year(m[3]), Number(m[1]), Number(m[2])) : null;
    case "DD-MM-YYYY":
      m = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})\b/.exec(t);
      return m ? iso(year(m[3]), Number(m[2]), Number(m[1])) : null;
    case "DD.MM.YYYY":
      m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\b/.exec(t);
      return m ? iso(year(m[3]), Number(m[2]), Number(m[1])) : null;
    case "DD-MMM-YYYY":
    case "DD MMM YYYY": {
      m = /^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{2}|\d{4})\b/.exec(t);
      if (!m) return null;
      const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
      return month ? iso(year(m[3]), month, Number(m[1])) : null;
    }
  }
}

// An amount as banks write it: "1,234.500", "-12.5", "(12.500)", "12.500 DR",
// "12.500 CR", "OMR 12.500". Blank = 0 (an empty debit or credit cell); null
// if it isn't a number.
export function parseStatementAmount(text: string): number | null {
  let t = text.trim();
  if (t === "" || t === "-") return 0;
  let sign = 1;
  if (/^\(.*\)$/.test(t)) {
    sign = -1;
    t = t.slice(1, -1);
  }
  const suffix = /\s*(DR|CR)\.?$/i.exec(t);
  if (suffix) {
    if (suffix[1].toUpperCase() === "DR") sign = -sign;
    t = t.slice(0, suffix.index);
  }
  t = t.replace(/^[A-Za-z]{3}\s*/, "").replace(/[A-Za-z]{3}$/, "").trim();
  if (t.startsWith("-")) {
    sign = -sign;
    t = t.slice(1);
  } else if (t.startsWith("+")) t = t.slice(1);
  t = t.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t) * sign;
  return Object.is(n, -0) ? 0 : n;
}

const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z]/g, "");

// A first guess from the headers, for a bank account with no saved mapping.
export function guessMapping(headers: string[]): BankCsvMapping {
  const find = (...words: string[]) => headers.find((h) => words.some((w) => norm(h).includes(w))) ?? null;
  const moneyIn = find("credit", "deposit", "moneyin", "paidin");
  const moneyOut = find("debit", "withdrawal", "moneyout", "paidout");
  const amount = find("amount");
  return {
    headerRow: 1,
    date: find("valuedate", "transactiondate", "postingdate", "date") ?? headers[0] ?? "",
    dateFormat: "DD/MM/YYYY",
    description: find("description", "narration", "details", "particulars", "remarks") ?? headers[1] ?? "",
    reference: find("reference", "ref", "cheque", "chq"),
    amountMode: moneyIn && moneyOut ? "split" : "single",
    amount: moneyIn && moneyOut ? null : amount,
    moneyIn: moneyIn && moneyOut ? moneyIn : null,
    moneyOut: moneyIn && moneyOut ? moneyOut : null,
    balance: find("balance"),
  };
}

// A first guess for a whole file: the header row is the first of the top
// 15 with a date column and an amount, debit or credit column (banks often
// put a title or the account details above it).
export function guessMappingFromRows(rows: string[][]): BankCsvMapping {
  const looksLikeHeaders = (cells: string[]) => {
    const n = cells.map(norm);
    return n.some((c) => c.includes("date")) && n.some((c) => /amount|debit|credit|withdrawal|deposit/.test(c));
  };
  const idx = rows.slice(0, 15).findIndex(looksLikeHeaders);
  const headerIdx = idx >= 0 ? idx : 0;
  return { ...guessMapping((rows[headerIdx] ?? []).map((h) => h.trim())), headerRow: headerIdx + 1 };
}

export type MappedFile = {
  headers: string[];
  lines: StatementLine[];
  problems: { row: number; message: string }[];
};

// Reads a parsed CSV (rows of cells) with a mapping. A row that's entirely
// blank, or has no date and no amount (a bank's sub-total or footer), is
// skipped; a row with a date it can't read is a problem.
export function applyMapping(rows: string[][], mapping: BankCsvMapping): MappedFile {
  const headerIdx = Math.max(0, mapping.headerRow - 1);
  const headers = (rows[headerIdx] ?? []).map((h) => h.trim());
  const col = (name: string | null) => (name ? headers.findIndex((h) => h === name) : -1);
  const problems: MappedFile["problems"] = [];
  const need: [string, number][] = [
    ["Date", col(mapping.date)],
    ["Description", col(mapping.description)],
    ...((mapping.amountMode === "single" ? [["Amount", col(mapping.amount)]] : [["Money in", col(mapping.moneyIn)], ["Money out", col(mapping.moneyOut)]]) as [string, number][]),
  ];
  const missing = need.filter(([, i]) => i < 0).map(([label]) => label);
  if (missing.length > 0) {
    return { headers, lines: [], problems: [{ row: mapping.headerRow, message: `Choose the column for: ${missing.join(", ")}` }] };
  }
  const [iDate, iDesc] = [col(mapping.date), col(mapping.description)];
  const [iRef, iAmt, iIn, iOut, iBal] = [col(mapping.reference), col(mapping.amount), col(mapping.moneyIn), col(mapping.moneyOut), col(mapping.balance)];
  const lines: StatementLine[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cells = rows[r];
    const cell = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    if (cells.every((c) => c.trim() === "")) continue;
    const rawDate = cell(iDate);
    const amount =
      mapping.amountMode === "single"
        ? parseStatementAmount(cell(iAmt))
        : (() => {
            const inV = parseStatementAmount(cell(iIn));
            const outV = parseStatementAmount(cell(iOut));
            return inV === null || outV === null ? null : Math.abs(inV) - Math.abs(outV);
          })();
    if (rawDate === "" && (amount === null || amount === 0)) continue;
    const date = parseStatementDate(rawDate, mapping.dateFormat);
    if (!date) {
      problems.push({ row: r + 1, message: `"${rawDate}" isn't a date in the ${mapping.dateFormat} format` });
      continue;
    }
    if (amount === null) {
      problems.push({ row: r + 1, message: "The amount isn't a number" });
      continue;
    }
    if (amount === 0) continue;
    const balance = iBal >= 0 && cell(iBal) !== "" ? parseStatementAmount(cell(iBal)) : null;
    lines.push({
      lineNo: r + 1,
      date,
      description: cell(iDesc),
      reference: cell(iRef),
      amount: Math.round(amount * 1000) / 1000,
      balance: balance === null ? null : Math.round(balance * 1000) / 1000,
    });
  }
  return { headers, lines, problems };
}

// The statement's dates, and its opening and closing balances when the file
// has a balance column (the first line's balance less its amount, the last
// line's balance). Banks list newest first or oldest first; the balances
// follow the file's own order (oldest first when the dates rise).
export function summarizeStatement(lines: StatementLine[]): {
  periodStart: string | null;
  periodEnd: string | null;
  moneyIn: number;
  moneyOut: number;
  openingBalance: number | null;
  closingBalance: number | null;
} {
  if (lines.length === 0) return { periodStart: null, periodEnd: null, moneyIn: 0, moneyOut: 0, openingBalance: null, closingBalance: null };
  const dates = lines.map((l) => l.date).sort();
  const th = (n: number) => Math.round(n * 1000);
  const moneyIn = lines.filter((l) => l.amount > 0).reduce((s, l) => s + th(l.amount), 0) / 1000;
  const moneyOut = lines.filter((l) => l.amount < 0).reduce((s, l) => s - th(l.amount), 0) / 1000;
  const newestFirst = lines.length > 1 && lines[0].date > lines[lines.length - 1].date;
  const ordered = newestFirst ? [...lines].reverse() : lines;
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  return {
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    moneyIn,
    moneyOut,
    openingBalance: first.balance === null ? null : (th(first.balance) - th(first.amount)) / 1000,
    closingBalance: last.balance === null ? null : last.balance,
  };
}

// Two lines are the same bank movement (an overlapping statement imported
// twice) when the date, amount and description match.
export const lineKey = (l: { date: string; amount: number; description: string }) =>
  `${l.date}|${Math.round(l.amount * 1000)}|${l.description.trim().toLowerCase().replace(/\s+/g, " ")}`;

// Splits a file's lines into new ones and ones already imported, by
// counting (0.5.79): a line is left out only while earlier statements hold
// more of the same lineKey than this file has used up. Two identical
// withdrawals on one day in one file are both kept; a statement that
// overlaps an earlier one adds only what the earlier one didn't have.
export function splitAgainstImported<T extends { date: string; amount: number; description: string }>(
  lines: T[],
  importedCounts: ReadonlyMap<string, number>
): { fresh: T[]; duplicates: T[] } {
  const left = new Map(importedCounts);
  const fresh: T[] = [];
  const duplicates: T[] = [];
  for (const l of lines) {
    const key = lineKey(l);
    const n = left.get(key) ?? 0;
    if (n > 0) {
      left.set(key, n - 1);
      duplicates.push(l);
    } else fresh.push(l);
  }
  return { fresh, duplicates };
}

// ---- Matching (0.5.78, A5 part 2) ----

// A journal line on the bank account's ledger account, as a candidate for a
// statement line: `amount` is signed like the statement (money in > 0).
export type BookLine = {
  journalLineId: number;
  entryId: number;
  date: string;
  description: string;
  amount: number;
};

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
  );

const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

// Book lines that could be this statement line: the same amount, at most
// `withinDays` apart, best first (the nearest date, then the most words in
// common between the descriptions and the reference).
export function rankCandidates(
  line: { date: string; amount: number; description: string; reference: string },
  books: BookLine[],
  withinDays = 30
): (BookLine & { days: number; common: number })[] {
  const target = Math.round(line.amount * 1000);
  const mine = words(`${line.description} ${line.reference}`);
  return books
    .filter((b) => Math.round(b.amount * 1000) === target)
    .map((b) => {
      const theirs = words(b.description);
      let common = 0;
      for (const w of mine) if (theirs.has(w)) common++;
      return { ...b, days: daysApart(line.date, b.date), common };
    })
    .filter((b) => b.days <= withinDays)
    .sort((a, b) => a.days - b.days || b.common - a.common || a.journalLineId - b.journalLineId);
}

// The suggestion shown for a statement line: the best candidate within a
// week, if any.
export const SUGGEST_WITHIN_DAYS = 7;
export function suggestMatch(
  line: { date: string; amount: number; description: string; reference: string },
  books: BookLine[]
): (BookLine & { days: number; common: number }) | null {
  const best = rankCandidates(line, books)[0];
  return best && best.days <= SUGGEST_WITHIN_DAYS ? best : null;
}

// ---- Reconciling (0.5.80, A5 part 4) ----

// A journal line on the bank's ledger account, for reconciling: `matchedOn`
// is the date of the statement line it's matched to (null when none).
export type ReconBookLine = { id: number; entryId: number; date: string; description: string; amount: number; matchedOn: string | null };
export type ReconStatementLine = { id: number; date: string; description: string; amount: number; matched: boolean };

export type Reconciliation = {
  periodEnd: string;
  closingBalance: number | null;
  booksBalance: number;
  // Bank lines (all statements of the account, dated up to periodEnd) with
  // nothing matched in the books.
  notInBooks: { lines: ReconStatementLine[]; total: number };
  // Book lines from the first statement's start to periodEnd not yet on a
  // statement dated up to periodEnd (cheques not yet cleared, deposits in
  // transit).
  notOnStatement: { lines: ReconBookLine[]; total: number };
  // Book lines dated after periodEnd matched to bank lines up to it.
  bookedLater: { lines: ReconBookLine[]; total: number };
  // The first statement's opening balance against the books' lines before
  // it that no statement has cleared: a difference here comes from before
  // the bank statements start (history not entered, or entered wrongly).
  opening: { firstStart: string; statementOpening: number | null; books: number; difference: number | null };
  // The statement's closing balance worked out from the books; null when a
  // balance is missing.
  expectedClosing: number | null;
  unexplained: number | null;
};

// Statement closing = books balance + bank lines not in the books − book
// lines not on a statement + lines booked after the date + the opening
// difference; anything left is unexplained. Worked in thousandths.
export function reconcileFigures(input: {
  periodEnd: string;
  closingBalance: number | null;
  firstStart: string;
  firstOpening: number | null;
  books: ReconBookLine[];
  statementLines: ReconStatementLine[];
}): Reconciliation {
  const th = (n: number) => Math.round(n * 1000);
  const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + th(x.amount), 0);
  const T = input.periodEnd;
  const inBooksByT = input.books.filter((b) => b.date <= T);
  const clearedByT = (b: ReconBookLine) => b.matchedOn !== null && b.matchedOn <= T;
  const history = inBooksByT.filter((b) => b.date < input.firstStart && !clearedByT(b));
  const notOnStatement = inBooksByT.filter((b) => b.date >= input.firstStart && !clearedByT(b));
  const bookedLater = input.books.filter((b) => b.date > T && clearedByT(b));
  const notInBooks = input.statementLines.filter((l) => l.date <= T && !l.matched);
  const books = sum(inBooksByT);
  const openingDiff = input.firstOpening === null ? null : th(input.firstOpening) - sum(history);
  const expected = openingDiff === null ? null : books + sum(notInBooks) - sum(notOnStatement) + sum(bookedLater) + openingDiff;
  return {
    periodEnd: T,
    closingBalance: input.closingBalance,
    booksBalance: books / 1000,
    notInBooks: { lines: notInBooks, total: sum(notInBooks) / 1000 },
    notOnStatement: { lines: notOnStatement, total: sum(notOnStatement) / 1000 },
    bookedLater: { lines: bookedLater, total: sum(bookedLater) / 1000 },
    opening: {
      firstStart: input.firstStart,
      statementOpening: input.firstOpening,
      books: sum(history) / 1000,
      difference: openingDiff === null ? null : openingDiff / 1000,
    },
    expectedClosing: expected === null ? null : expected / 1000,
    unexplained: expected === null || input.closingBalance === null ? null : (th(input.closingBalance) - expected) / 1000,
  };
}
