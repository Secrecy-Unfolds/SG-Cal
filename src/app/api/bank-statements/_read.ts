import { decodeCsv, parseCsv } from "@/lib/imports/csvRead";
import { getFinancialAccountById } from "@/lib/financialAccounts";
import { applyMapping, guessMappingFromRows, summarizeStatement, type BankCsvMapping } from "@/lib/bankStatementDisplay";
import { asMapping, getMapping, splitDuplicates } from "@/lib/bankStatements";

// Shared by the preview and import routes (0.5.77, A5 part 1): the form's
// file, bank account and mapping, read the same way for both.

export const STATEMENT_MAX_BYTES = 2 * 1024 * 1024;

export type ReadStatement =
  | { error: string; status: number }
  | {
      accountId: number;
      currency: string;
      fileName: string;
      rows: string[][];
      mapping: BankCsvMapping;
      mappingSource: "form" | "saved" | "guessed";
    };

export async function readStatementForm(form: FormData | null): Promise<ReadStatement> {
  const file = form?.get("file");
  if (!form || !(file instanceof Blob)) return { error: "Choose the bank's CSV file", status: 400 };
  if (file.size > STATEMENT_MAX_BYTES) return { error: "The file is over 2 MB. Export a shorter period.", status: 400 };
  const accountId = Number(form.get("financialAccountId"));
  const account = Number.isInteger(accountId) && accountId > 0 ? await getFinancialAccountById(accountId) : null;
  if (!account) return { error: "Choose the bank or cash account", status: 400 };
  const decoded = decodeCsv(new Uint8Array(await file.arrayBuffer()));
  if (!decoded.ok) return { error: decoded.error, status: 400 };
  const parsed = parseCsv(decoded.text);
  if (!parsed.ok) return { error: parsed.error, status: 400 };
  if (parsed.rows.length < 2) return { error: "The file has no rows under its headers", status: 400 };
  let mapping: BankCsvMapping | null = null;
  let mappingSource: "form" | "saved" | "guessed" = "guessed";
  const raw = form.get("mapping");
  if (typeof raw === "string" && raw) {
    try {
      mapping = asMapping(JSON.parse(raw));
    } catch {
      mapping = null;
    }
    if (!mapping) return { error: "The column mapping isn't complete", status: 400 };
    mappingSource = "form";
  } else {
    mapping = await getMapping(account.id);
    if (mapping) mappingSource = "saved";
    else mapping = guessMappingFromRows(parsed.rows);
  }
  return {
    accountId: account.id,
    currency: account.currency,
    fileName: file instanceof File ? file.name : "statement.csv",
    rows: parsed.rows,
    mapping,
    mappingSource,
  };
}

// What importing would do: the lines read, the rows it couldn't read, the
// ones already imported, and the dates and balances.
export async function previewOf(read: Exclude<ReadStatement, { error: string }>) {
  const mapped = applyMapping(read.rows, read.mapping);
  const { fresh, duplicates } = await splitDuplicates(read.accountId, mapped.lines);
  return {
    mapped,
    fresh,
    duplicates,
    summary: summarizeStatement(mapped.lines),
  };
}
