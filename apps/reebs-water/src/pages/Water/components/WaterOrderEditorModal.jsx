import { DateField, InlineNotice, SelectField, useERPDialog } from "@faako/ui";
import WaterCustomerPicker from "./WaterCustomerPicker";
import { AppIcon } from "../../../components/AppIcon.jsx";
import { faBoxArchive, faFloppyDisk, faMoneyCheckDollar, faWallet, faXmark } from "../../../icons/iconSet.js";
import DialogCloseButton from "../../../components/DialogCloseButton.jsx";
import PortalAction from "../../../components/PortalAction.jsx";
import WaterOrderPayments from "./WaterOrderPayments.jsx";

export default function WaterOrderEditorModal({
  activeOrderId,
  activeOrder,
  orderForm,
  setOrderForm,
  orderPreview,
  orderError,
  canManageWaterPricing,
  customerPickerProps,
  closeOrderEditor,
  handleOrderSubmit,
  handleOrderDelete,
  orderPayments = [],
  onRecordPayment,
  onUseCredit,
  onVerifyLegacy,
  onCorrectPayment,
  onMovePayment,
  canReconcilePayments,
  normalizeChannel,
  normalizeSalePaymentStatus,
  getSalePaymentStatusLabel,
  formatDateTime,
  formatDate,
  formatCurrency,
  saving,
  loading,
}) {
  const dialogRef = useERPDialog({
    open: Boolean(activeOrderId && orderForm),
    onClose: saving ? undefined : closeOrderEditor,
  });
  if (!activeOrderId || !orderForm) return null;

  return (
    <div ref={dialogRef} className="admin-modal ui-erp-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="water-order-modal-title" tabIndex={-1}>
      <div className="admin-modal-panel ui-erp-modal ui-erp-modal--lg water-order-modal water-order-editor-modal bubble-card">
        <header className="ui-erp-dialog__header" role="presentation">
          <div>
            <h2 id="water-order-modal-title">Order #{orderForm.orderId || activeOrderId}</h2>
            {orderForm.productName ? <p className="admin-modal-meta">{orderForm.productName}</p> : null}
            <div className="water-order-modal-meta">
              <span
                className={`water-module-order-pill is-${normalizeSalePaymentStatus(
                  orderForm.paymentStatus,
                  orderForm.paymentMethod
                )}`}
              >
                {getSalePaymentStatusLabel(orderForm.paymentStatus, orderForm.paymentMethod)}
              </span>
              <span className="admin-modal-meta">{orderForm.paymentReference || `WATER-${orderForm.id}`}</span>
              {activeOrder?.createdAt ? (
                <span className="admin-modal-meta">Created {formatDateTime(activeOrder.createdAt)}</span>
              ) : null}
              {orderForm.updatedAt ? (
                <span className="admin-modal-meta">
                  Edited {formatDateTime(orderForm.updatedAt)}
                  {orderForm.updatedByName ? ` by ${orderForm.updatedByName}` : ""}
                </span>
              ) : null}
            </div>
          </div>
          <DialogCloseButton onClick={closeOrderEditor} disabled={saving} />
        </header>

        <form className="water-module-form ui-erp-dialog__body water-order-modal-form water-order-editor-form" onSubmit={handleOrderSubmit}>
          {orderForm.sharedLineCount > 1 ? (
            <p className="water-module-inline-note">
              This order has {orderForm.sharedLineCount} products. The customer, date and payment method
              belong to the whole order, so they cannot be changed from this product line.
            </p>
          ) : null}
          <div className="water-order-modal-grid">
            <label className="water-order-modal-field--wide">
              Customer
              <WaterCustomerPicker {...customerPickerProps} required locked={orderForm.sharedLineCount > 1} />
            </label>
            <label>
              Phone
              <input
                type="tel"
                inputMode="tel"
                value={orderForm.customerPhone}
                readOnly={Boolean(orderForm.customerId)}
                onChange={(event) =>
                  setOrderForm((prev) => (prev ? { ...prev, customerPhone: event.target.value } : prev))
                }
                placeholder="024 000 0000"
              />
            </label>
            <label>
              Type
              <SelectField
                value={orderForm.saleChannel}
                onChangeValue={(nextValue) =>
                  setOrderForm((prev) =>
                    prev ? { ...prev, saleChannel: normalizeChannel(String(nextValue)) } : prev
                  )
                }
                ariaLabel="Order type"
              >
                <option value="retail">Retail</option>
                <option value="company">Company</option>
              </SelectField>
            </label>
            <label>
              Qty
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={orderForm.quantity}
                onChange={(event) =>
                  setOrderForm((prev) => (prev ? { ...prev, quantity: event.target.value } : prev))
                }
                required
              />
            </label>
            <label>
              Sale price
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={orderForm.unitPrice}
                onChange={(event) =>
                  setOrderForm((prev) => (prev ? { ...prev, unitPrice: event.target.value } : prev))
                }
                readOnly={!canManageWaterPricing}
                required
              />
            </label>
            <label>
              Date
              <DateField
                value={orderForm.date}
                onChangeValue={(nextValue) =>
                  setOrderForm((prev) => (prev ? { ...prev, date: nextValue } : prev))
                }
                required
                disabled={orderForm.sharedLineCount > 1}
                ariaLabel="Order date"
              />
            </label>
            <label className="water-order-modal-field--wide">
              Notes
              <textarea
                rows="3"
                value={orderForm.notes}
                onChange={(event) =>
                  setOrderForm((prev) => (prev ? { ...prev, notes: event.target.value } : prev))
                }
                placeholder="Optional"
              />
            </label>
          </div>

          <dl className="water-order-modal-summary">
            {orderPreview?.discountAmount ? (
              <div><dt>Discount</dt><dd>{formatCurrency(orderPreview.discountAmount)}</dd></div>
            ) : null}
            <div><dt>Total</dt><dd>{formatCurrency(orderPreview?.total)}</dd></div>
            <div><dt>{activeOrder?.legacyPaymentCompatibility ? "Marked paid (unverified)" : "Paid"}</dt><dd>{formatCurrency(activeOrder?.amountPaidCents)}</dd></div>
            <div><dt>Balance</dt><dd>{formatCurrency(activeOrder?.balanceDueCents)}</dd></div>
          </dl>

          <WaterOrderPayments payments={orderPayments} canReconcilePayments={canReconcilePayments}
            onCorrect={onCorrectPayment} onMove={onMovePayment} saving={saving}
            formatCurrency={formatCurrency} formatDate={formatDate} />
          {activeOrder && !activeOrder.legacyPaymentCompatibility && activeOrder.balanceDueCents > 0 ? (
            <div className="water-order-payment-buttons">
              <PortalAction icon={faMoneyCheckDollar} label="Record payment" onClick={() => onRecordPayment(activeOrder)} disabled={saving || loading} />
              {activeOrder.customerId ? <PortalAction icon={faWallet} label="Use customer credit" onClick={() => onUseCredit(activeOrder)} disabled={saving || loading} /> : null}
            </div>
          ) : null}
          {activeOrder?.legacyPaymentCompatibility && canReconcilePayments ? (
            <div className="water-order-payment-buttons">
              <PortalAction icon={faMoneyCheckDollar} label="Verify payment" onClick={() => onVerifyLegacy(activeOrder)} disabled={saving || loading} />
            </div>
          ) : null}
          {orderError ? <InlineNotice tone="error" compact title="Order not saved" message={orderError} /> : null}

          <div className="water-order-modal-actions">
            <PortalAction
              icon={faBoxArchive} label="Archive order"
              className="admin-secondary water-order-delete-btn"
              onClick={(event) => handleOrderDelete(activeOrder, event)}
              disabled={saving || loading || activeOrder?.amountPaidCents > 0}
            />
            <PortalAction icon={faXmark} label="Cancel" onClick={closeOrderEditor} />
            <PortalAction type="submit" className="admin-primary" icon={faFloppyDisk} label={saving ? "Saving..." : "Save order"} disabled={saving || loading} />
          </div>
        </form>
      </div>
    </div>
  );
}
