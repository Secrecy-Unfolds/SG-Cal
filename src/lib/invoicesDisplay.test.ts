import { describe, expect, it } from "vitest";

// 0.5.81: a payment's VAT part.
import { paymentVatPart } from "@/lib/invoicesDisplay";
describe("paymentVatPart", () => {
  // An invoice of 100.000 + 5.000 VAT = 105.000.
  const inv = { totalTh: 105000, vatTh: 5000 };

  it("takes the VAT in proportion, and the parts add up to the invoice's VAT", () => {
    const first = paymentVatPart({ ...inv, receivedTh: 0, vatReceivedTh: 0, paymentTh: 33333 });
    expect(first).toBe(1587); // 33.333 × 5 / 105 = 1.5873
    const second = paymentVatPart({ ...inv, receivedTh: 33333, vatReceivedTh: first, paymentTh: 33333 });
    const last = paymentVatPart({ ...inv, receivedTh: 66666, vatReceivedTh: first + second, paymentTh: 38334 });
    expect(first + second + last).toBe(5000);
    expect(paymentVatPart({ ...inv, receivedTh: 0, vatReceivedTh: 0, paymentTh: 105000 })).toBe(5000);
  });

  it("is nothing without VAT, and never more than the payment", () => {
    expect(paymentVatPart({ totalTh: 100000, vatTh: 0, receivedTh: 0, vatReceivedTh: 0, paymentTh: 100000 })).toBe(0);
    expect(paymentVatPart({ ...inv, receivedTh: 0, vatReceivedTh: 0, paymentTh: 1 })).toBe(0);
    expect(paymentVatPart({ totalTh: 999_999_999_999_999, vatTh: 47_619_047_619_047, receivedTh: 0, vatReceivedTh: 0, paymentTh: 999_999_999_999_999 })).toBe(47_619_047_619_047);
  });
});
