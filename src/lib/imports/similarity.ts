// "Did you mean …?" for names typed into an import file (0.5.20): a new
// plan, milestone or stage whose name looks like one that already exists
// (or another new one in the same file) is probably a typo that would
// otherwise quietly create a duplicate. Pure.

// Letters and digits only, lower case, single spaces: "Q1 – Growth!" and
// "q1 growth" are the same name.
export function normalizeName(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Edits (insert, delete, change, or swap two neighbours) to turn a into b,
// giving up once it's past `max`.
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, rows[i - 2][j - 2] + 1);
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    rows.push(row);
  }
  return rows[a.length][b.length];
}

// "Stage 1" / "Stage 2", "Q1 Growth" / "Q2 Growth", "Phase A" / "Phase B":
// one short word or number differs, which is a series, not a typo.
function isSeries(a: string, b: string): boolean {
  const ta = a.split(" ");
  const tb = b.split(" ");
  if (ta.length !== tb.length) return false;
  const differing = ta.map((t, i) => [t, tb[i]] as const).filter(([x, y]) => x !== y);
  if (differing.length !== 1) return false;
  const [x, y] = differing[0];
  const short = (t: string) => t.length <= 2 || /\d/.test(t);
  return short(x) && short(y);
}

// The candidate `name` most likely mistypes, or null. Exact matches (after
// normalizing) count; otherwise up to 1 edit for names of 4–7 characters
// and 2 for longer ones. Names under 4 characters are never flagged.
export function lookalike(name: string, candidates: Iterable<string>): string | null {
  const n = normalizeName(name);
  if (n.length === 0) return null;
  let best: { name: string; distance: number } | null = null;
  for (const candidate of candidates) {
    const c = normalizeName(candidate);
    if (c === n) return candidate;
    const allowed = Math.min(2, Math.floor(Math.min(n.length, c.length) / 4));
    if (allowed === 0 || isSeries(n, c)) continue;
    const distance = editDistance(n, c, allowed);
    if (distance <= allowed && (!best || distance < best.distance)) best = { name: candidate, distance };
  }
  return best?.name ?? null;
}
