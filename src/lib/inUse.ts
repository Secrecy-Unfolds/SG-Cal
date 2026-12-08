// A record with others under it isn't deleted along with them (0.5.97, gap
// audit; the user: "1"). Before, deleting a customer also deleted their
// invoices (paid ones too), an investor their investments and payouts, a
// supporter their support records, a vendor bill its payments, and took
// those out of the ledger. Now the delete is refused, naming what's there;
// the database refuses too (the 0.5.97 schema block), as a backstop.

export class InUseError extends Error {
  readonly status = 409;
}

export function isInUseError(err: unknown): err is InUseError {
  return err instanceof InUseError;
}

// One kind of record under the one being deleted.
export type Dependent = { count: number; one: string; many: string };

// "This customer has 3 invoices and 1 sales order: remove those first, or
// keep the customer." Null when nothing is under it. Pure, for tests.
export function inUseMessage(thing: string, dependents: Dependent[]): string | null {
  const present = dependents.filter((d) => d.count > 0);
  if (present.length === 0) return null;
  const parts = present.map((d) => `${d.count} ${d.count === 1 ? d.one : d.many}`);
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  const those = present.length === 1 && present[0].count === 1 ? "that" : "those";
  return `This ${thing} has ${list}: remove ${those} first, or keep the ${thing}.`;
}

export function assertNothingUnder(thing: string, dependents: Dependent[]): void {
  const message = inUseMessage(thing, dependents);
  if (message) throw new InUseError(message);
}

// The database refused the delete because a record still points at it (one
// added after the check above): 23001 from an ON DELETE RESTRICT reference
// (the 0.5.97 backstop), 23503 from one with no rule.
export function isForeignKeyViolation(err: unknown): boolean {
  const code = typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
  return code === "23001" || code === "23503";
}

// A delete route's answer when the delete was refused, or null for any
// other error (rethrow it). Pure, for tests.
export function refusedDeleteMessage(err: unknown, thing: string): string | null {
  if (isInUseError(err)) return err.message;
  if (isForeignKeyViolation(err)) return `This ${thing} still has records linked to it, so it can't be deleted.`;
  return null;
}
