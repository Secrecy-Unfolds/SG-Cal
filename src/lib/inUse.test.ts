import { describe, expect, it } from "vitest";
import { InUseError, assertNothingUnder, inUseMessage, refusedDeleteMessage } from "@/lib/inUse";

// 0.5.97: a record with others under it isn't deleted along with them.
describe("inUseMessage", () => {
  it("names what's there", () => {
    expect(
      inUseMessage("customer", [
        { count: 3, one: "invoice", many: "invoices" },
        { count: 1, one: "sales order", many: "sales orders" },
      ])
    ).toBe("This customer has 3 invoices and 1 sales order: remove those first, or keep the customer.");
  });
  it("one record: 'that'", () => {
    expect(inUseMessage("investor", [{ count: 1, one: "investment", many: "investments" }])).toBe(
      "This investor has 1 investment: remove that first, or keep the investor."
    );
  });
  it("leaves out what isn't there; three kinds read as a list", () => {
    expect(
      inUseMessage("vendor bill", [
        { count: 2, one: "payment", many: "payments" },
        { count: 0, one: "credit note", many: "credit notes" },
        { count: 1, one: "open payment run", many: "open payment runs" },
      ])
    ).toBe("This vendor bill has 2 payments and 1 open payment run: remove those first, or keep the vendor bill.");
    expect(
      inUseMessage("x", [
        { count: 1, one: "a", many: "as" },
        { count: 2, one: "b", many: "bs" },
        { count: 3, one: "c", many: "cs" },
      ])
    ).toBe("This x has 1 a, 2 bs and 3 cs: remove those first, or keep the x.");
  });
  it("nothing under it: null, and the delete goes ahead", () => {
    expect(inUseMessage("customer", [{ count: 0, one: "invoice", many: "invoices" }])).toBeNull();
    expect(() => assertNothingUnder("customer", [{ count: 0, one: "invoice", many: "invoices" }])).not.toThrow();
    expect(() => assertNothingUnder("customer", [{ count: 2, one: "invoice", many: "invoices" }])).toThrow(InUseError);
  });
});

describe("refusedDeleteMessage", () => {
  it("the app's own refusal, the database's, or neither", () => {
    expect(refusedDeleteMessage(new InUseError("This customer has 1 invoice: remove that first, or keep the customer."), "customer")).toBe(
      "This customer has 1 invoice: remove that first, or keep the customer."
    );
    expect(refusedDeleteMessage({ code: "23503" }, "customer")).toBe("This customer still has records linked to it, so it can't be deleted.");
    // ON DELETE RESTRICT (the backstop) answers 23001, not 23503.
    expect(refusedDeleteMessage({ code: "23001" }, "customer")).toBe("This customer still has records linked to it, so it can't be deleted.");
    expect(refusedDeleteMessage(new Error("boom"), "customer")).toBeNull();
    expect(refusedDeleteMessage({ code: "23505" }, "customer")).toBeNull();
  });
});
