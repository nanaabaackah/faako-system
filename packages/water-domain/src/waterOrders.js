// Order preview for REEBS Water orders with one or more product lines.
// Amounts are integer pesewas. The server re-prices every line from its locked
// current prices; this preview mirrors those rules so the form shows the total
// that will be recorded, and splits one order discount into per-line discounts.

export const MAX_WATER_ORDER_LINES = 10;

const toCents = (value) => {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : null;
};

const toQuantity = (value) => {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

// Same rule as the API: company price for company customers, otherwise the bulk
// price from the product's bulk threshold, otherwise the retail price.
export const resolveWaterLineUnitPrice = (quantity, pricing, saleChannel) => {
  const useBulk = pricing?.bulkPrice !== null && pricing?.bulkPrice !== undefined
    && quantity >= Math.max(1, Number(pricing?.bulkThreshold) || 1);
  const configured = saleChannel === "company"
    ? pricing?.companyPrice
    : useBulk ? pricing?.bulkPrice : pricing?.retailPrice;
  const numeric = Number(configured);
  return configured !== null && configured !== undefined && Number.isFinite(numeric) && numeric >= 0
    ? numeric : null;
};

export const resolveWaterLineRate = (quantity, pricing, saleChannel) => {
  if (saleChannel === "company") return "company";
  const useBulk = pricing?.bulkPrice !== null && pricing?.bulkPrice !== undefined
    && quantity >= Math.max(1, Number(pricing?.bulkThreshold) || 1);
  return useBulk ? "bulk" : "retail";
};

const parsePercentBps = (value) => {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const bps = Math.round(Number(text) * 100);
  return bps > 0 && bps < 10000 ? bps : null;
};

// Split an amount across lines in proportion to their subtotals, using the
// largest-remainder method so the parts always add up to the whole amount.
export const allocateWaterOrderDiscount = (amountCents, subtotals) => {
  const total = subtotals.reduce((sum, value) => sum + value, 0);
  if (!(amountCents > 0) || total <= 0) return subtotals.map(() => 0);
  const exact = subtotals.map((value) => (amountCents * value) / total);
  const parts = exact.map(Math.floor);
  let remainder = amountCents - parts.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (const { index } of order) {
    if (remainder <= 0) break;
    parts[index] += 1;
    remainder -= 1;
  }
  return parts;
};

export const buildWaterOrderPreview = ({
  lines = [],
  pricingByProduct = {},
  saleChannel = "retail",
  discountType = "none",
  discountValue = "",
} = {}) => {
  const previewLines = lines.map((line) => {
    const quantity = toQuantity(line.quantity);
    const pricing = pricingByProduct[line.productKey] || null;
    const suggestedUnitPrice = resolveWaterLineUnitPrice(quantity, pricing, saleChannel);
    const enteredUnitPrice = toCents(line.unitPrice);
    const unitPrice = enteredUnitPrice ?? suggestedUnitPrice ?? 0;
    return {
      productKey: line.productKey,
      quantity,
      suggestedUnitPrice,
      unitPrice,
      rate: resolveWaterLineRate(quantity, pricing, saleChannel),
      usesCustomUnitPrice: enteredUnitPrice !== null && enteredUnitPrice !== suggestedUnitPrice,
      pricingConfigured: suggestedUnitPrice !== null,
      subtotal: quantity * unitPrice,
      discountAmount: 0,
    };
  });

  const subtotal = previewLines.reduce((sum, line) => sum + line.subtotal, 0);
  if (discountType === "percent") {
    const bps = parsePercentBps(discountValue);
    for (const line of previewLines) {
      const amount = bps ? Math.round((line.subtotal * bps) / 10000) : 0;
      line.discountAmount = amount > 0 && amount < line.subtotal ? amount : 0;
    }
  } else if (discountType === "amount") {
    const requested = toCents(discountValue) || 0;
    const capped = subtotal > 0 ? Math.min(requested, subtotal - 1) : 0;
    const parts = allocateWaterOrderDiscount(capped, previewLines.map((line) => line.subtotal));
    previewLines.forEach((line, index) => {
      line.discountAmount = parts[index] > 0 && parts[index] < line.subtotal ? parts[index] : 0;
    });
  }
  for (const line of previewLines) line.total = line.subtotal - line.discountAmount;

  const discountAmount = previewLines.reduce((sum, line) => sum + line.discountAmount, 0);
  return {
    lines: previewLines,
    subtotal,
    discountAmount,
    total: subtotal - discountAmount,
    quantity: previewLines.reduce((sum, line) => sum + line.quantity, 0),
    pricingConfigured: previewLines.length > 0 && previewLines.every((line) => line.pricingConfigured),
    complete: previewLines.length > 0 && previewLines.every((line) => line.quantity > 0 && line.productKey),
  };
};

const formatMoneyInput = (cents) => (cents / 100).toFixed(2);

// The create_order request lines. A price is sent only when the operator may
// override it and has changed it; the server prices every other line itself.
export const toWaterOrderRequestLines = (preview, { discountType = "none", discountValue = "", canOverridePrice = false } = {}) =>
  preview.lines.map((line) => {
    const request = { productKey: line.productKey, quantity: line.quantity };
    if (canOverridePrice && line.usesCustomUnitPrice) request.unitPrice = formatMoneyInput(line.unitPrice);
    if (line.discountAmount > 0 && discountType === "percent") {
      request.discountType = "percent";
      request.discountValue = String(discountValue).trim();
    } else if (line.discountAmount > 0 && discountType === "amount") {
      request.discountType = "amount";
      request.discountValue = formatMoneyInput(line.discountAmount);
    }
    return request;
  });

// Groups order lines (waterSale rows) into orders, keeping the first-seen order
// of the input. A line saved before orders existed has orderId equal to its own
// id, so it is an order of one line. Shared fields come from the first line;
// money is added across lines. Pack quantities are not added: products differ.
export const groupWaterOrderLines = (lines = []) => {
  const orders = new Map();
  for (const line of Array.isArray(lines) ? lines : []) {
    const orderId = Number(line?.orderId ?? line?.id);
    if (!Number.isFinite(orderId)) continue;
    if (!orders.has(orderId)) orders.set(orderId, []);
    orders.get(orderId).push(line);
  }
  return [...orders.entries()].map(([orderId, orderLines]) => {
    const sorted = [...orderLines].sort((left, right) => Number(left.id) - Number(right.id));
    const [first] = sorted;
    const sum = (field) => sorted.reduce((total, line) => total + (Number(line?.[field]) || 0), 0);
    return {
      orderId,
      lines: sorted,
      date: first.date,
      dueDate: first.dueDate ?? null,
      createdAt: first.createdAt,
      customerId: first.customerId ?? null,
      customerName: first.customerName || "",
      saleChannel: first.saleChannel,
      paymentMethod: first.paymentMethod,
      notes: first.notes || "",
      totalAmount: sum("totalAmount"),
      amountPaidCents: sum("amountPaidCents"),
      balanceDueCents: sum("balanceDueCents"),
      legacyPaymentCompatibility: sorted.some((line) => Boolean(line.legacyPaymentCompatibility)),
    };
  });
};
