// Website enquiries carry whatever the visitor typed (CS-02). Nothing on the form is
// verified, so staff see when it differs from the customer record it was matched to.

const WEBSITE_SOURCES = new Set(["contact_form", "website"]);

const cleanName = (value) => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
const cleanEmail = (value) => String(value || "").trim().toLowerCase();
// Compare the last nine digits, so 024…, +233 24… and 233 24… count as one number.
const cleanPhone = (value) => String(value || "").replace(/\D/g, "").slice(-9);

export const isWebsiteEnquiry = (request) => WEBSITE_SOURCES.has(String(request?.source || "").toLowerCase());

export const getEnquiryDifferences = (request, customer) => {
  if (!request || !customer) return [];
  const differences = [];
  const fields = [
    ["Name", request.name, customer.name, cleanName],
    ["Email", request.email, customer.email, cleanEmail],
    ["Phone", request.phone, customer.phone, cleanPhone],
  ];
  for (const [label, submitted, stored, clean] of fields) {
    const submittedValue = String(submitted || "").trim();
    if (!submittedValue) continue;
    if (clean(submittedValue) !== clean(stored)) {
      differences.push({ label, submitted: submittedValue });
    }
  }
  return differences;
};
