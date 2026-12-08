import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { del } from "@vercel/blob";
import { publicBlobAuth } from "@/lib/privateBlob";
import type {
  ProcurementStatus,
  RfqStatus,
  VendorDocumentCategory,
  VendorDocumentRow,
} from "@/lib/procurementDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { deleteStoredFile } from "@/lib/privateBlob";

// Single source of truth lives in procurementDisplay.ts (client-safe — no
// server-only imports), so client components can use it directly without
// pulling in `pg`.
export type { ProcurementStatus, RfqStatus } from "@/lib/procurementDisplay";
export {
  PROCUREMENT_STATUSES,
  PROCUREMENT_STATUS_LABELS,
  isProcurementStatus,
  isRfqStatus,
} from "@/lib/procurementDisplay";

// Vendor identity (name/country/niche) is global — the same vendor can be
// linked to several products. Each product's offering for a vendor
// (pricing/terms/rating/delivery/warranty) lives on the join row instead —
// see ProductVendorRow below.
export type VendorRow = {
  id: number;
  name: string;
  country: string;
  niche: string;
  email: string;
  phone: string;
  alternate_email: string;
  website: string;
  created_at: Date;
};

// One row = one vendor's offering on one product (procurement_product_vendors
// joined with its vendor's identity, denormalized for display).
export type ProductVendorRow = {
  id: number;
  product_id: number;
  vendor_id: number;
  name: string;
  country: string;
  niche: string;
  pricing: string;
  payment_terms: string;
  quality_rating: number | null;
  delivery_period: string;
  warranty: string;
  price_rating: number | null;
  delivery_rating: number | null;
  warranty_rating: number | null;
  quote_received_on: string | null; // "YYYY-MM-DD"
  quote_valid_until: string | null; // "YYYY-MM-DD"
  email: string;
  rfq_status: RfqStatus | null;
  rfq_sent_at: Date | null;
  created_at: Date;
};

export type ProductRow = {
  id: number;
  name: string;
  picture_url: string | null;
  description: string;
  required_for: string;
  // Optional structured link alongside the free-text "required for" above —
  // not a replacement (Organization structure, Phase 3).
  project_id: number | null;
  project_name: string | null;
  required_by: string | null; // "YYYY-MM-DD"
  quantity_needed: number;
  quantity_unit: string;
  customs_notes: string;
  unit_price: string | null; // numeric comes back as a string from pg
  shipping_cost: string | null;
  customs_cost: string | null;
  currency: string;
  purchase_date_expected: string | null; // "YYYY-MM-DD"
  expected_arrival: string | null; // "YYYY-MM-DD"
  status: ProcurementStatus;
  preferred_vendor_id: number | null;
  preference_remarks: string;
  notifications_muted: boolean;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  updated_at: Date;
};

const PRODUCT_SELECT = `
  SELECT p.id, p.name, p.picture_url, p.description, p.required_for, p.project_id, pr.name AS project_name,
         p.required_by,
         p.quantity_needed, p.quantity_unit, p.customs_notes,
         p.unit_price, p.shipping_cost, p.customs_cost, p.currency,
         p.purchase_date_expected, p.expected_arrival, p.status,
         p.preferred_vendor_id, p.preference_remarks, p.notifications_muted,
         p.created_by, u.username AS created_by_username, p.created_at, p.updated_at
  FROM procurement_products p
  LEFT JOIN users u ON u.id = p.created_by
  LEFT JOIN projects pr ON pr.id = p.project_id
`;

export async function listProducts(): Promise<ProductRow[]> {
  const res = await query<ProductRow>(`${PRODUCT_SELECT} ORDER BY p.created_at DESC`);
  return res.rows;
}

// Paginated sibling — used only by the Procurement page's Products table
// (via its API route). accounting/page.tsx threads the unchanged
// listProducts() above (unfiltered, full list) into CapitalBudgetsClient's
// product-picker dropdown, so that consumer must keep getting every row.
export async function listProductsPage(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<ProductRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = PRODUCT_SELECT.replace(
    "FROM procurement_products p",
    ", COUNT(*) OVER() AS total_count FROM procurement_products p"
  );
  const res = await query<ProductRow & { total_count: string }>(
    `${selectWithCount} ORDER BY p.created_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getProductById(id: number): Promise<ProductRow | null> {
  const res = await query<ProductRow>(`${PRODUCT_SELECT} WHERE p.id = $1`, [id]);
  return res.rows[0] ?? null;
}

const PRODUCT_VENDOR_SELECT = `
  SELECT pv.id, pv.product_id, pv.vendor_id, v.name, v.country, v.niche, v.email,
         pv.pricing, pv.payment_terms, pv.quality_rating, pv.delivery_period,
         pv.warranty, pv.price_rating, pv.delivery_rating, pv.warranty_rating,
         pv.quote_received_on, pv.quote_valid_until, pv.rfq_status, pv.rfq_sent_at, pv.created_at
  FROM procurement_product_vendors pv
  JOIN procurement_vendors v ON v.id = pv.vendor_id
`;

export async function listVendorsForProduct(productId: number): Promise<ProductVendorRow[]> {
  const res = await query<ProductVendorRow>(
    `${PRODUCT_VENDOR_SELECT} WHERE pv.product_id = $1 ORDER BY pv.created_at ASC`,
    [productId]
  );
  return res.rows;
}

export async function getProductVendorById(id: number): Promise<ProductVendorRow | null> {
  const res = await query<ProductVendorRow>(`${PRODUCT_VENDOR_SELECT} WHERE pv.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Whether vendorId is linked to productId — used to validate a product's
// preferred_vendor_id actually points at one of its own linked vendors.
export async function productHasVendor(productId: number, vendorId: number): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM procurement_product_vendors WHERE product_id = $1 AND vendor_id = $2`,
    [productId, vendorId]
  );
  return res.rows.length > 0;
}

export async function searchVendors(q: string): Promise<VendorRow[]> {
  const res = await query<VendorRow>(
    `SELECT id, name, country, niche, email, phone, alternate_email, website, created_at FROM procurement_vendors
     WHERE name ILIKE '%' || $1 || '%' ORDER BY name ASC LIMIT 10`,
    [q]
  );
  return res.rows;
}

export type VendorWithProductsRow = VendorRow & {
  products: { id: number; name: string }[];
  documents: VendorDocumentRow[];
};

// No hidden non-UI consumer found (grep confirmed only the Procurement
// page's own Vendors table calls this) — converted in place, no `...Page`
// sibling needed.
export async function listVendors(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<VendorWithProductsRow>> {
  // Products and documents are separate correlated subqueries (not joins) so
  // one can't multiply the other's rows. COUNT(*) OVER() reads the pre-LIMIT
  // row set independently of these per-row scalar subqueries, so it composes
  // safely alongside them.
  const { limit, offset } = toLimitOffset(page, pageSize);
  const res = await query<VendorWithProductsRow & { total_count: string }>(
    `SELECT v.id, v.name, v.country, v.niche, v.email, v.phone, v.alternate_email, v.website, v.created_at,
            COUNT(*) OVER() AS total_count,
            COALESCE(
              (SELECT json_agg(json_build_object('id', p.id, 'name', p.name) ORDER BY p.name)
               FROM procurement_product_vendors pv JOIN procurement_products p ON p.id = pv.product_id
               WHERE pv.vendor_id = v.id),
              '[]'
            ) AS products,
            COALESCE(
              (SELECT json_agg(json_build_object(
                  -- Never the storage address: files open through
                  -- /api/files/vendor-document/<id> (0.5.31).
                  'id', d.id, 'vendor_id', d.vendor_id, 'category', d.category, 'blob_url', '',
                  'file_name', d.file_name, 'mime_type', d.mime_type, 'size_bytes', d.size_bytes,
                  'uploaded_by_username', du.username, 'uploaded_at', d.uploaded_at
                ) ORDER BY d.uploaded_at DESC)
               FROM procurement_vendor_documents d LEFT JOIN users du ON du.id = d.uploaded_by
               WHERE d.vendor_id = v.id),
              '[]'
            ) AS documents
     FROM procurement_vendors v
     ORDER BY v.name ASC
     LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getVendorById(id: number): Promise<VendorRow | null> {
  const res = await query<VendorRow>(
    `SELECT id, name, country, niche, email, phone, alternate_email, website, created_at
     FROM procurement_vendors WHERE id = $1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function updateVendorIdentity(id: number, input: VendorIdentityInput): Promise<VendorRow | null> {
  const res = await query<VendorRow>(
    `UPDATE procurement_vendors SET name = $1, country = $2, niche = $3, email = $4, phone = $5, alternate_email = $6, website = $7
     WHERE id = $8
     RETURNING id, name, country, niche, email, phone, alternate_email, website, created_at`,
    [input.name, input.country, input.niche, input.email, input.phone, input.alternateEmail, input.website, id]
  );
  return res.rows[0] ?? null;
}

// Cascades via the schema's own FKs: procurement_product_vendors.vendor_id is
// ON DELETE CASCADE (removes every product link) and
// procurement_products.preferred_vendor_id is ON DELETE SET NULL (clears it
// on any product that had this vendor marked preferred).
//
// Its uploaded documents' DB rows cascade too, but the files in Blob storage
// don't — those are deleted best-effort after the DB delete succeeds (same
// reasoning as lib/planDeliverables.ts's deleteDeliverableDef).
export async function deleteVendor(id: number): Promise<void> {
  const docs = await query<{ blob_url: string }>(
    `SELECT blob_url FROM procurement_vendor_documents WHERE vendor_id = $1`,
    [id]
  );
  await query(`DELETE FROM procurement_vendors WHERE id = $1`, [id]);
  await Promise.all(docs.rows.map((d) => deleteStoredFile(d.blob_url)));
}

export async function addVendorDocument(input: {
  vendorId: number;
  category: VendorDocumentCategory;
  blobUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: number;
}): Promise<VendorDocumentRow> {
  const res = await query<VendorDocumentRow>(
    `WITH ins AS (
       INSERT INTO procurement_vendor_documents (vendor_id, category, blob_url, file_name, mime_type, size_bytes, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *
     )
     SELECT ins.id, ins.vendor_id, ins.category, ins.blob_url, ins.file_name, ins.mime_type, ins.size_bytes,
            u.username AS uploaded_by_username, ins.uploaded_at
     FROM ins LEFT JOIN users u ON u.id = ins.uploaded_by`,
    [input.vendorId, input.category, input.blobUrl, input.fileName, input.mimeType, input.sizeBytes, input.uploadedBy]
  );
  return res.rows[0];
}

export async function getVendorDocument(
  id: number
): Promise<{ id: number; vendor_id: number; blob_url: string } | null> {
  const res = await query<{ id: number; vendor_id: number; blob_url: string }>(
    `SELECT id, vendor_id, blob_url FROM procurement_vendor_documents WHERE id = $1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function deleteVendorDocument(id: number): Promise<void> {
  const doc = await getVendorDocument(id);
  if (!doc) return;
  await query(`DELETE FROM procurement_vendor_documents WHERE id = $1`, [id]);
  await deleteStoredFile(doc.blob_url);
}

export type ProductInput = {
  name: string;
  pictureUrl: string | null;
  description: string;
  requiredFor: string;
  projectId: number | null;
  requiredBy: string | null; // "YYYY-MM-DD"
  quantityNeeded: number;
  quantityUnit: string;
  customsNotes: string;
  unitPrice: number | null;
  shippingCost: number | null;
  customsCost: number | null;
  currency: string;
  purchaseDateExpected: string | null; // "YYYY-MM-DD"
  expectedArrival: string | null; // "YYYY-MM-DD"
  status: ProcurementStatus;
  preferenceRemarks: string;
  notificationsMuted: boolean;
};

export async function createProduct(
  input: ProductInput & { createdBy: number }
): Promise<ProductRow> {
  const id = await withTransaction((client) => insertProduct(client, input));
  const created = await getProductById(id);
  if (!created) throw new Error("Failed to load created product");
  return created;
}

// The INSERT alone, on a caller's transaction client — shared by
// createProduct() and decideRequisition() (lib/purchaseRequisitions.ts),
// which must create the product in the same transaction that claims the
// requisition. Returns the new id only: a read through the pooled query()
// wouldn't see the row until the caller's transaction commits.
export async function insertProduct(
  client: PoolClient,
  input: ProductInput & { createdBy: number }
): Promise<number> {
  const res = await client.query<{ id: number }>(
    `INSERT INTO procurement_products
       (name, picture_url, description, required_for, project_id, required_by, quantity_needed, quantity_unit,
        customs_notes, unit_price, shipping_cost, customs_cost, currency, purchase_date_expected,
        expected_arrival, status, preference_remarks, notifications_muted, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
     RETURNING id`,
    [
      input.name,
      input.pictureUrl,
      input.description,
      input.requiredFor,
      input.projectId,
      input.requiredBy,
      input.quantityNeeded,
      input.quantityUnit,
      input.customsNotes,
      input.unitPrice,
      input.shippingCost,
      input.customsCost,
      input.currency,
      input.purchaseDateExpected,
      input.expectedArrival,
      input.status,
      input.preferenceRemarks,
      input.notificationsMuted,
      input.createdBy,
    ]
  );
  return res.rows[0].id;
}

export async function updateProduct(
  id: number,
  input: ProductInput & { preferredVendorId: number | null }
): Promise<ProductRow | null> {
  const existing = await getProductById(id);
  await query(
    `UPDATE procurement_products
     SET name = $1, picture_url = $2, description = $3, required_for = $4, project_id = $5, required_by = $6,
         quantity_needed = $7, quantity_unit = $8, customs_notes = $9, unit_price = $10,
         shipping_cost = $11, customs_cost = $12, currency = $13, purchase_date_expected = $14,
         expected_arrival = $15, status = $16, preference_remarks = $17, preferred_vendor_id = $18,
         notifications_muted = $19, updated_at = now()
     WHERE id = $20`,
    [
      input.name,
      input.pictureUrl,
      input.description,
      input.requiredFor,
      input.projectId,
      input.requiredBy,
      input.quantityNeeded,
      input.quantityUnit,
      input.customsNotes,
      input.unitPrice,
      input.shippingCost,
      input.customsCost,
      input.currency,
      input.purchaseDateExpected,
      input.expectedArrival,
      input.status,
      input.preferenceRemarks,
      input.preferredVendorId,
      input.notificationsMuted,
      id,
    ]
  );
  if (existing?.picture_url && existing.picture_url !== input.pictureUrl) {
    await del(existing.picture_url, publicBlobAuth()).catch(() => {});
  }
  return getProductById(id);
}

export async function deleteProduct(id: number): Promise<void> {
  const existing = await getProductById(id);
  await query(`DELETE FROM procurement_products WHERE id = $1`, [id]);
  if (existing?.picture_url) {
    await del(existing.picture_url, publicBlobAuth()).catch(() => {});
  }
}

export type VendorIdentityInput = {
  name: string;
  country: string;
  niche: string;
  email: string;
  phone: string;
  alternateEmail: string;
  website: string; // already normalized (see normalizeWebsite) or ""
};

export type VendorOfferingInput = {
  pricing: string;
  paymentTerms: string;
  qualityRating: number | null;
  deliveryPeriod: string;
  warranty: string;
  priceRating: number | null;
  deliveryRating: number | null;
  warrantyRating: number | null;
  quoteReceivedOn: string | null; // "YYYY-MM-DD"
  quoteValidUntil: string | null; // "YYYY-MM-DD"
};

export async function createVendor(input: VendorIdentityInput): Promise<VendorRow> {
  const res = await query<VendorRow>(
    `INSERT INTO procurement_vendors (name, country, niche, email, phone, alternate_email, website)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, name, country, niche, email, phone, alternate_email, website, created_at`,
    [input.name, input.country, input.niche, input.email, input.phone, input.alternateEmail, input.website]
  );
  return res.rows[0];
}

// Thrown when a vendor is already linked to this product (unique_violation on
// procurement_product_vendors' (product_id, vendor_id) constraint).
export class VendorAlreadyLinkedError extends Error {}

export async function linkVendorToProduct(
  productId: number,
  vendorId: number,
  offering: VendorOfferingInput
): Promise<ProductVendorRow> {
  let joinId: number;
  try {
    const res = await query<{ id: number }>(
      `INSERT INTO procurement_product_vendors
         (product_id, vendor_id, pricing, payment_terms, quality_rating, delivery_period, warranty,
          price_rating, delivery_rating, warranty_rating, quote_received_on, quote_valid_until)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id`,
      [
        productId,
        vendorId,
        offering.pricing,
        offering.paymentTerms,
        offering.qualityRating,
        offering.deliveryPeriod,
        offering.warranty,
        offering.priceRating,
        offering.deliveryRating,
        offering.warrantyRating,
        offering.quoteReceivedOn,
        offering.quoteValidUntil,
      ]
    );
    joinId = res.rows[0].id;
  } catch (err: any) {
    if (err?.code === "23505") throw new VendorAlreadyLinkedError();
    throw err;
  }
  const created = await getProductVendorById(joinId);
  if (!created) throw new Error("Failed to load created product-vendor link");
  return created;
}

export async function updateProductVendorOffering(
  id: number,
  offering: VendorOfferingInput
): Promise<ProductVendorRow | null> {
  await query(
    `UPDATE procurement_product_vendors
     SET pricing = $1, payment_terms = $2, quality_rating = $3, delivery_period = $4, warranty = $5,
         price_rating = $6, delivery_rating = $7, warranty_rating = $8,
         quote_received_on = $9, quote_valid_until = $10
     WHERE id = $11`,
    [
      offering.pricing,
      offering.paymentTerms,
      offering.qualityRating,
      offering.deliveryPeriod,
      offering.warranty,
      offering.priceRating,
      offering.deliveryRating,
      offering.warrantyRating,
      offering.quoteReceivedOn,
      offering.quoteValidUntil,
      id,
    ]
  );
  return getProductVendorById(id);
}

// Sending an RFQ sets status to "requested" and stamps when — the actual
// email (to the vendor's own address, an external recipient) is sent by
// the caller (route.ts), not here, matching this file's convention of
// staying pure data logic.
export async function markRfqSent(id: number): Promise<ProductVendorRow | null> {
  await query(`UPDATE procurement_product_vendors SET rfq_status = 'requested', rfq_sent_at = now() WHERE id = $1`, [id]);
  return getProductVendorById(id);
}

// Marks the outcome once the vendor responds (or doesn't) — no email, this
// is Admin-level recording what happened, not triggering a notification.
export async function updateRfqStatus(id: number, status: RfqStatus): Promise<ProductVendorRow | null> {
  await query(`UPDATE procurement_product_vendors SET rfq_status = $1 WHERE id = $2`, [status, id]);
  return getProductVendorById(id);
}

// Removes this product's link to the vendor only — the vendor's identity
// and its links to any other products are untouched. Since the vendor row
// itself isn't deleted, the preferred_vendor_id FK's ON DELETE SET NULL
// doesn't fire here, so clear it explicitly if this was the preferred vendor.
export async function unlinkVendorFromProduct(id: number): Promise<void> {
  const link = await getProductVendorById(id);
  await query(`DELETE FROM procurement_product_vendors WHERE id = $1`, [id]);
  if (link) {
    await query(
      `UPDATE procurement_products SET preferred_vendor_id = NULL WHERE id = $1 AND preferred_vendor_id = $2`,
      [link.product_id, link.vendor_id]
    );
  }
}
