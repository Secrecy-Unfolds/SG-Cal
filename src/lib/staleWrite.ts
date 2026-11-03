// A change request (anything but GET/HEAD) to the app's own /api/ that came
// back 409 or 404 means the page was showing something that has since moved
// on: 409 — the record is no longer in the state the action needs (decided,
// withdrawn, paid, closed, already reopened…); 404 — it's gone (deleted in
// another tab or by someone else). AppShell's fetch wrapper uses this to
// reload the page's data, so after the error the user sees what's actually
// there instead of a stale "Pending" row. API convention: such stale-state
// answers are 409, not 400 (400 stays for bad input, which a reload can't
// fix).
export function isStaleWrite(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  status: number,
  origin: string
): boolean {
  if (status !== 409 && status !== 404) return false;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (method === "GET" || method === "HEAD") return false;
  let url: URL;
  try {
    url = new URL(input instanceof Request ? input.url : String(input), origin);
  } catch {
    return false;
  }
  return url.origin === origin && url.pathname.startsWith("/api/");
}
