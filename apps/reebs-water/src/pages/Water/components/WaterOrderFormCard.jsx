import { DateField, SelectField } from "@faako/ui";
import { AppIcon } from "../../../components/AppIcon.jsx";
import { faMinus, faPlus, faReceipt, faTrash } from "../../../icons/iconSet.js";
import WaterCustomerPicker from "./WaterCustomerPicker";
import PortalAction from "../../../components/PortalAction.jsx";

export default function WaterOrderFormCard({
  onSubmit,
  saleForm,
  setSaleForm,
  saleCustomerLabel,
  customerPickerProps,
  canManageWaterPricing,
  orderPreview,
  products,
  maxLines,
  salePaymentLabel,
  saleDiscountType,
  salePaymentOptions,
  saleDiscountOptions,
  onLineChange,
  onLineQuantityChange,
  onAdjustLineQuantity,
  onAddLine,
  onRemoveLine,
  onDiscountChange,
  formatCurrency,
  saving,
  loading,
  pricingAvailable,
}) {
  const productName = (key) => products.find((entry) => entry.key === key)?.name || key;
  const usedProducts = new Set(saleForm.lines.map((line) => line.productKey));
  const canAddLine = saleForm.lines.length < maxLines && products.some((entry) => !usedProducts.has(entry.key));
  const rateLabel = (line) => (line.usesCustomUnitPrice ? "Custom rate"
    : line.rate === "company" ? "Company rate" : line.rate === "bulk" ? "Bulk rate" : "Retail rate");
  return (
    <section id="water-sale" tabIndex={-1} aria-label="Record Water sale" className="water-module-order-section">
      <article className="admin-card water-module-card">
        <div className="water-module-card-head">
          <div>
            <h2 className="water-module-card-title">New order</h2>
          </div>
        </div>
        <form className="water-module-form water-module-order-form" onSubmit={onSubmit}>
          <div className="water-module-sale-block water-module-order-form-block water-module-order-form-block--customer">
            <label>
              <div className="water-module-inline-head">
                <span className="water-module-field-label">{saleCustomerLabel}</span>
              </div>
              <WaterCustomerPicker {...customerPickerProps} required />
            </label>
            <div className="water-module-sale-inline-grid">
              <label>
                <div className="water-module-inline-head">
                  <span className="water-module-field-label">Phone Number (Optional)</span>
                </div>
                <input
                  type="tel"
                  inputMode="tel"
                  value={saleForm.customerPhone}
                  readOnly={Boolean(saleForm.customerId)}
                  onChange={(event) =>
                    setSaleForm((prev) => ({ ...prev, customerPhone: event.target.value }))
                  }
                  placeholder="024 000 0000"
                />
              </label>
              <label>
                <div className="water-module-inline-head">
                  <span className="water-module-field-label">Date</span>
                </div>
                <DateField
                  value={saleForm.date}
                  onChangeValue={(nextValue) => setSaleForm((prev) => ({ ...prev, date: nextValue }))}
                  required
                  ariaLabel="Sale date"
                />
              </label>
            </div>
          </div>

          <fieldset className="water-module-order-lines" aria-describedby="water-order-lines-total">
            <legend className="water-module-field-label">Products</legend>
            {orderPreview.lines.map((line, index) => {
              const formLine = saleForm.lines[index];
              const label = productName(line.productKey);
              return (
                <div className="water-module-order-line" key={formLine.id} role="group" aria-label={`Order line ${index + 1}: ${label}`}>
                  <SelectField
                    ariaLabel={`Product for line ${index + 1}`}
                    fieldClassName="water-module-order-line-product"
                    value={line.productKey}
                    onChangeValue={(nextValue) => onLineChange(formLine.id, { productKey: String(nextValue), unitPrice: "" })}
                  >
                    {products.map((entry) => (
                      <option key={entry.key} value={entry.key}
                        disabled={entry.key !== line.productKey && usedProducts.has(entry.key)}>
                        {entry.name}
                      </option>
                    ))}
                  </SelectField>
                  <div className="water-module-stepper" aria-label={`${label} quantity control`}>
                    <button type="button" className="water-module-stepper-btn"
                      onClick={() => onAdjustLineQuantity(formLine.id, -1)} aria-label={`Reduce ${label} quantity`}>
                      <AppIcon icon={faMinus} />
                    </button>
                    <input
                      aria-label={`${label} quantity`}
                      type="number"
                      min="1"
                      inputMode="numeric"
                      value={formLine.quantity}
                      onChange={(event) => onLineQuantityChange(formLine.id, event.target.value)}
                      required
                    />
                    <button type="button" className="water-module-stepper-btn"
                      onClick={() => onAdjustLineQuantity(formLine.id, 1)} aria-label={`Increase ${label} quantity`}>
                      <AppIcon icon={faPlus} />
                    </button>
                  </div>
                  <label className="water-module-order-line-price">
                    <span className="water-module-field-label">{rateLabel(line)}</span>
                    <input
                      aria-label={`${label} price per pack`}
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={formLine.unitPrice || (line.suggestedUnitPrice === null ? "" : (line.suggestedUnitPrice / 100).toFixed(2))}
                      onChange={(event) => onLineChange(formLine.id, { unitPrice: event.target.value })}
                      placeholder="0.00"
                      readOnly={!canManageWaterPricing}
                      required
                    />
                  </label>
                  <strong className="water-module-order-line-total" aria-label={`${label} line total`}>
                    {formatCurrency(line.total)}
                  </strong>
                  {saleForm.lines.length > 1 ? (
                    <button type="button" className="water-module-stepper-btn water-module-order-line-remove"
                      onClick={() => onRemoveLine(formLine.id)} aria-label={`Remove ${label}`}>
                      <AppIcon icon={faTrash} />
                    </button>
                  ) : null}
                </div>
              );
            })}
            {canAddLine ? (
              <button type="button" className="water-module-quick-btn water-module-order-line-add" onClick={onAddLine}>
                <AppIcon icon={faPlus} /> Add product
              </button>
            ) : null}
            {!pricingAvailable ? (
              <p className="water-module-inline-note" role="alert">
                A current price is missing for a product in this order. An administrator must update the product prices before sale.
              </p>
            ) : null}
          </fieldset>

          <div className="water-module-order-form-columns">
            <div className="water-module-order-form-column">
              <div className="water-module-sale-block water-module-order-form-block">
                <span className="water-module-field-label">Customer type</span>
                <div className="water-module-toggle-row" role="radiogroup" aria-label="Customer type">
                  <button
                    type="button"
                    className={`water-module-toggle-btn ${saleForm.saleChannel === "retail" ? "is-active" : ""}`}
                    onClick={() => setSaleForm((prev) => ({ ...prev, saleChannel: "retail" }))}
                    aria-pressed={saleForm.saleChannel === "retail"}
                  >
                    Retail
                  </button>
                  <button
                    type="button"
                    className={`water-module-toggle-btn ${saleForm.saleChannel === "company" ? "is-active" : ""}`}
                    onClick={() => setSaleForm((prev) => ({ ...prev, saleChannel: "company" }))}
                    aria-pressed={saleForm.saleChannel === "company"}
                  >
                    Company
                  </button>
                </div>
              </div>
            </div>

            <div className="water-module-order-form-column water-module-order-form-column--divided">
              <div className="water-module-sale-block water-module-order-form-block">
                <div className="water-module-inline-head">
                  <span className="water-module-field-label">Payment</span>
                </div>
                <div className="water-module-quick-actions" role="radiogroup" aria-label="Payment method">
                  {salePaymentOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`water-module-quick-btn ${
                        saleForm.paymentMethod === option.value ? "is-active" : ""
                      }`}
                      onClick={() => setSaleForm((prev) => ({ ...prev, paymentMethod: option.value }))}
                      aria-pressed={saleForm.paymentMethod === option.value}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                {saleForm.paymentMethod === "momo" ? (
                  <p className="water-module-inline-note">MoMo stays pending until payment is confirmed. Recording an order does not request a payment.</p>
                ) : null}
              </div>
            </div>

          </div>

          <div className="water-module-sale-block water-module-order-form-block water-module-order-form-block--full">
            <div className="water-module-inline-head">
              <span className="water-module-field-label">Discount</span>
            </div>
            <div className="water-module-quick-actions" role="radiogroup" aria-label="Discount type">
              {saleDiscountOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`water-module-quick-btn ${saleDiscountType === option.value ? "is-active" : ""}`}
                  onClick={() =>
                    setSaleForm((prev) => ({
                      ...prev,
                      discountType: option.value,
                      discountValue: option.value === "none" ? "" : prev.discountValue,
                    }))
                  }
                  aria-pressed={saleDiscountType === option.value}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {saleDiscountType !== "none" ? (
              <label>
                {saleDiscountType === "amount" ? "Discount amount (GHS)" : "Discount percent"}
                <input
                  type="number"
                  min="0.01"
                  max={saleDiscountType === "percent" ? "99.99" : undefined}
                  step="0.01"
                  inputMode="decimal"
                  value={saleForm.discountValue}
                  onChange={(event) => onDiscountChange(event.target.value)}
                  placeholder={saleDiscountType === "amount" ? "0.00" : "5"}
                  required
                />
              </label>
            ) : null}
          </div>

          <div className="water-module-order-form-actions">
            <div className="water-module-order-form-summary">
              <div>
                <span>Packs</span>
                <strong>{orderPreview.quantity}</strong>
              </div>
              <div>
                <span>Payment</span>
                <strong>{salePaymentLabel}</strong>
              </div>
              <div>
                <span>Subtotal</span>
                <strong>{formatCurrency(orderPreview.subtotal)}</strong>
              </div>
              <div id="water-order-lines-total">
                <span>Total</span>
                <strong>{formatCurrency(orderPreview.total)}</strong>
              </div>
              {orderPreview.discountAmount > 0 ? (
                <div className="water-module-order-form-summary-item--full">
                  <span>Discount</span>
                  <strong>{formatCurrency(orderPreview.discountAmount)}</strong>
                </div>
              ) : null}
            </div>

            <PortalAction
              type="submit"
              className="admin-primary"
              disabled={saving || loading || !pricingAvailable}
              icon={faReceipt} label={saving ? "Saving..." : `Record ${formatCurrency(orderPreview.total)}`}
            />
          </div>
        </form>
      </article>
    </section>
  );
}
