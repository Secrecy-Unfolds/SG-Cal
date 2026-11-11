// The 404 text every API route answers with (0.4.56 — v5 "Clearer 'no
// longer exists' messages", the user's pick: per-record wording). Since
// 0.4.47 that text shows inside the confirm dialog, and since 0.4.50 a 404
// on a write is the usual answer when someone removed the record in another
// tab — so it says *what* is gone and *why* it may be, not just "Not found".
// Client-safe (no imports). src/lib/notFound.test.ts fails if a bare
// "Not found" creeps back into a route.
export function goneMessage(thing: string, how = "deleted"): string {
  return `This ${thing} no longer exists — it may have been ${how}.`;
}
