import { describe, expect, it } from "vitest";
import { devRecipients } from "@/lib/mailer";

// 0.5.21: off production, only the Super Admin gets email ("no emails from
// dev except to the super admin").
describe("devRecipients", () => {
  const supers = ["Boss@Example.test"];
  const to = ["staff@example.test", "boss@example.test", "other@example.test"];

  it("in production, sends to everyone as before", () => {
    expect(devRecipients(to, supers, "production")).toEqual({ send: to, heldBack: [] });
  });

  it("anywhere else (next dev, tests), keeps only Super Admin addresses", () => {
    for (const env of ["development", "test", undefined]) {
      expect(devRecipients(to, supers, env)).toEqual({
        send: ["boss@example.test"],
        heldBack: ["staff@example.test", "other@example.test"],
      });
    }
  });

  it("holds back everything when no Super Admin is on the list", () => {
    expect(devRecipients(["staff@example.test"], supers, "development").send).toEqual([]);
  });
});
