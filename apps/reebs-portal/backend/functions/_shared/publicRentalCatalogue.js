// Public rental catalogue rules (owner decision, 27 Dec 2026), shared by the bouncy castle,
// indoor game and machine endpoints. An anonymous request sees only rows whose stock item is
// active, not archived or deleted, and marked "Show on website", and gets only allow-listed
// fields: no quantities, piece counts or staff notes. Availability is "check-date", as
// rentals are booked by date. Signed-in staff keep the full list, as before.

export const publicRentalProductFilter = (productAlias = "p") => `(
  ${productAlias}.id IS NOT NULL
  AND ${productAlias}."showOnWebsite" = true
  AND COALESCE(${productAlias}."isActive", true) = true
  AND COALESCE(${productAlias}."isArchived", false) = false
  AND COALESCE(${productAlias}."isDeleted", false) = false
)`;

export const PUBLIC_RENTAL_STATUS = "check-date";

export const toPublicRentalRows = (rows, fields) =>
  (Array.isArray(rows) ? rows : []).map((row) => {
    const item = { stockStatus: PUBLIC_RENTAL_STATUS };
    for (const field of fields) {
      if (Object.hasOwn(row || {}, field)) item[field] = row[field];
    }
    return item;
  });

// The product columns the filter needs. Without them (a database older than R4.1) the
// public list fails closed, returning nothing rather than every row.
export const canFilterPublicRentals = (productColumns) =>
  ["id", "showOnWebsite", "isActive", "isArchived", "isDeleted"].every((name) =>
    productColumns.has(name)
  );
