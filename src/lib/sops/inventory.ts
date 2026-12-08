import type { ModuleSops } from "@/lib/sops/types";

// Inventory & Warehouse SOPs (0.5.107), as the module stands at 0.5.106.

const INV = "Sidebar → Supply Chain → Inventory & Warehouse";

export const INVENTORY_SOPS: ModuleSops = {
  moduleKey: "inventory",
  intro:
    "The register of what we hold: fixed, depreciating and consumable items, with quantity, cost, location and facility. Items arrive here automatically from a purchase order's goods receipt; depreciating items feed the General Ledger's depreciation.",
  topics: [
    {
      title: "Items",
      sops: [
        {
          id: "inv-roles",
          question: "Who can do what in Inventory?",
          who: "Everyone using Inventory should know this.",
          where: "—",
          steps: [
            "A Department mapped to Inventory (e.g. Inventory Management): sees the register, read only.",
            "Admin-level: adds, edits and deletes items.",
          ],
        },
        {
          id: "inv-add-item",
          question: "How do I add an item?",
          who: "Admin-level",
          where: `${INV} → + Add Item`,
          steps: [
            "Press + Add Item.",
            {
              text: "Fill in:",
              sub: [
                "Name, asset type (fixed, depreciating or consumable), quantity and unit.",
                "Purchase cost, currency and purchase date.",
                "For a depreciating item: the useful life in months and its equipment account. Its current value is then worked out (straight-line).",
                "Location, facility (optional, alongside the location) and notes.",
              ],
            },
            "Press Save.",
          ],
          notes: [
            "Bought through Procurement, an item is created by the purchase order's goods receipt; don't add it again.",
            "To add many: Import CSV on the Inventory page (Account menu → Imports → Inventory).",
          ],
          related: ["inv-depreciation"],
        },
        {
          id: "inv-edit-item",
          question: "How do I change or remove an item?",
          who: "Admin-level",
          where: `${INV} → the item`,
          steps: ["Open the item, change what's needed and press Save; or press Delete and confirm."],
          notes: ["A depreciating item's current value can't be typed: it follows its cost, purchase date and useful life."],
        },
        {
          id: "inv-depreciation",
          question: "How do depreciating items get into the books?",
          who: "Admin-level (the item details); the Super Admin (starting depreciation)",
          where: "Inventory (the item); Accounting → General Ledger → Fixed assets",
          steps: [
            "Give each depreciating item its equipment account, cost, purchase date and useful life.",
            "The Super Admin starts depreciation once in General Ledger → Fixed assets (see Accounting's depreciation SOP); later items are brought in there with Bring into the books.",
          ],
          result: "Depreciation posts to the ledger every month-end.",
        },
      ],
    },
  ],
};
