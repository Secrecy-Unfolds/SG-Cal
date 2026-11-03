import { describe, expect, it } from "vitest";
import { MAX_TOASTS, dismissToast, getToasts, subscribeToasts, toast } from "@/lib/toast";

function clear() {
  for (const t of getToasts()) dismissToast(t.id);
}

describe("toast store", () => {
  it("adds a toast, success by default", () => {
    clear();
    toast("Vendor saved");
    expect(getToasts()).toEqual([expect.objectContaining({ message: "Vendor saved", tone: "success" })]);
  });

  it("keeps only the newest MAX_TOASTS", () => {
    clear();
    for (let i = 1; i <= MAX_TOASTS + 2; i++) toast(`Saved ${i}`);
    const messages = getToasts().map((t) => t.message);
    expect(messages).toHaveLength(MAX_TOASTS);
    expect(messages.at(-1)).toBe(`Saved ${MAX_TOASTS + 2}`);
    expect(messages[0]).toBe("Saved 3");
  });

  it("dismisses by id and leaves the rest", () => {
    clear();
    const a = toast("Vendor deleted", "neutral");
    toast("Vendor added");
    dismissToast(a);
    expect(getToasts().map((t) => t.message)).toEqual(["Vendor added"]);
  });

  it("returns the same snapshot until something changes", () => {
    clear();
    toast("Saved");
    const before = getToasts();
    dismissToast(-1); // unknown id: no change
    expect(getToasts()).toBe(before);
  });

  it("notifies subscribers, and stops after unsubscribing", () => {
    clear();
    let calls = 0;
    const unsubscribe = subscribeToasts(() => calls++);
    const id = toast("Saved");
    dismissToast(id);
    unsubscribe();
    toast("Saved again");
    expect(calls).toBe(2);
  });
});
