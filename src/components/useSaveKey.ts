"use client";

import { useMemo, useRef } from "react";
import { SAVE_KEY_HEADER, newSaveKey } from "@/lib/saveKey";

// One save key per mounted "create" form (see lib/saveKey.ts). post() sends
// it with the request, so pressing Save again after a lost reply returns the
// record the first attempt made instead of creating another.
//
// The key is replaced once a save is settled: after a success (a form that
// stays mounted, like "Send to Procurement", starts its next create fresh),
// and after the server's "may already have been saved" 409 — the user has
// then been told to check the list, and saving again is their decision.
//
// send() (0.4.83) is for a form that both creates and edits: a POST goes
// through post() with the key; a PUT/PATCH is a plain JSON request (an edit
// repeated is harmless).
export function useSaveKey() {
  const keyRef = useRef<string | null>(null);

  return useMemo(() => {
    async function post(url: string, body: unknown): Promise<Response> {
      if (!keyRef.current) keyRef.current = newSaveKey();
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", [SAVE_KEY_HEADER]: keyRef.current },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        keyRef.current = null;
      } else if (res.status === 409) {
        const data = await res
          .clone()
          .json()
          .catch(() => null);
        if (data?.saveUncertain) keyRef.current = null;
      }
      return res;
    }

    return {
      // For a form that stays mounted and can be reopened for a different
      // record: call when it opens.
      reset() {
        keyRef.current = null;
      },
      post,
      async send(url: string, method: string, body: unknown): Promise<Response> {
        if (method.toUpperCase() === "POST") return post(url, body);
        return fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      },
    };
  }, []);
}
