import { useMemo, useState } from "react";
import {
  WATER_MAX_BULK_THRESHOLD,
  WATER_MAX_CREDIT_TERMS_DAYS,
  WATER_PAYMENT_METHODS,
  WATER_PRODUCT_NAME_LENGTH,
} from "@faako/water-domain/waterSettings";
import PortalAction from "../../../components/PortalAction.jsx";
import { faFloppyDisk } from "../../../icons/iconSet.js";
import LoadingSkeleton from "../../../components/LoadingSkeleton.jsx";

const toForm = (settings) => ({
  creditTermsDays: String(settings?.creditTermsDays ?? 14),
  momo: settings?.paymentMethods?.momo !== false,
  credit: settings?.paymentMethods?.credit !== false,
  products: (settings?.products || []).map((product) => ({
    key: product.key, defaultName: product.defaultName, name: product.name, bulkThreshold: String(product.bulkThreshold),
  })),
});

const sameForm = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const wholeNumber = (value, min, max) => /^\d+$/.test(String(value).trim()) && Number(value) >= min && Number(value) <= max;

// Settings (owner and admin). Changes apply to new orders from now on; recorded
// orders keep their prices, payment method and due date. The API validates and
// audits every change.
export default function WaterSettings({ settings, saving, loading, onSave }) {
  const initial = useMemo(() => toForm(settings), [settings]);
  const [form, setForm] = useState(initial);
  const [basis, setBasis] = useState(initial);
  // Saved settings arrive as a new object: start again from them.
  if (basis !== initial) {
    setBasis(initial);
    setForm(initial);
  }
  const changed = !sameForm(form, initial);
  const termsValid = wholeNumber(form.creditTermsDays, 0, WATER_MAX_CREDIT_TERMS_DAYS);
  const names = form.products.map((product) => (product.name.trim() || product.defaultName).toLowerCase());
  const productProblem = form.products.find((product) => !wholeNumber(product.bulkThreshold, 1, WATER_MAX_BULK_THRESHOLD))
    ? `The bulk price starts at a whole number of packs from 1 to ${WATER_MAX_BULK_THRESHOLD}.`
    : form.products.find((product) => {
      const length = (product.name.trim() || product.defaultName).length;
      return length < WATER_PRODUCT_NAME_LENGTH.min || length > WATER_PRODUCT_NAME_LENGTH.max;
    }) ? `Product names must be ${WATER_PRODUCT_NAME_LENGTH.min} to ${WATER_PRODUCT_NAME_LENGTH.max} characters.`
      : new Set(names).size !== names.length ? "Give each product a different name." : null;
  const canSave = changed && termsValid && !productProblem && !saving && !loading;
  const updateProduct = (key, field, value) => setForm((current) => ({
    ...current, products: current.products.map((product) => (product.key === key ? { ...product, [field]: value } : product)),
  }));

  if (!settings) {
    return loading ? <LoadingSkeleton label="Loading Water settings…" layout="form" /> : <p className="water-module-empty" role="status">Update the REEBS API to change Water settings.</p>;
  }

  return (
    <section className="water-module-ledgers">
      <form className="admin-card water-module-table-card water-module-form water-settings-form" aria-label="Water settings"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          onSave({
            creditTermsDays: Number(form.creditTermsDays),
            paymentMethods: { momo: form.momo, credit: form.credit },
            products: form.products.map((product) => ({
              key: product.key, name: product.name.trim(), bulkThreshold: Number(product.bulkThreshold),
            })),
          });
        }}>
        <fieldset className="water-settings-group">
          <legend>Payment methods for new orders</legend>
          {WATER_PAYMENT_METHODS.map((method) => (
            <label key={method.value} className="water-credit-checkbox">
              <input type="checkbox" checked={method.alwaysOn || form[method.value]}
                disabled={method.alwaysOn || saving}
                onChange={(event) => setForm((current) => ({ ...current, [method.value]: event.target.checked }))} />
              <span>{method.label}{method.alwaysOn ? <span className="water-settings-hint"> · Always offered</span> : null}</span>
            </label>
          ))}
          <p className="water-settings-hint">Orders already recorded keep their payment method.</p>
        </fieldset>

        <fieldset className="water-settings-group">
          <legend>Credit terms</legend>
          <label>
            Pay-later orders are due after (days)
            <input type="number" inputMode="numeric" min="0" max={WATER_MAX_CREDIT_TERMS_DAYS} step="1"
              value={form.creditTermsDays} disabled={saving} aria-invalid={!termsValid}
              onChange={(event) => setForm((current) => ({ ...current, creditTermsDays: event.target.value }))} />
          </label>
          <p className="water-settings-hint">{termsValid
            ? "Applies to new pay-later orders. Existing due dates do not change."
            : `Enter a whole number of days from 0 to ${WATER_MAX_CREDIT_TERMS_DAYS}.`}</p>
        </fieldset>

        <fieldset className="water-settings-group">
          <legend>Products</legend>
          <div className="water-settings-products">
            {form.products.map((product) => (
              <div key={product.key} className="water-settings-product">
                <label>
                  Name shown for {product.defaultName}
                  <input type="text" maxLength={WATER_PRODUCT_NAME_LENGTH.max} value={product.name} disabled={saving}
                    placeholder={product.defaultName} onChange={(event) => updateProduct(product.key, "name", event.target.value)} />
                </label>
                <label>
                  Bulk price from (packs)
                  <input type="number" inputMode="numeric" min="1" max={WATER_MAX_BULK_THRESHOLD} step="1"
                    value={product.bulkThreshold} disabled={saving}
                    aria-label={`Bulk price from (packs) for ${product.defaultName}`}
                    onChange={(event) => updateProduct(product.key, "bulkThreshold", event.target.value)} />
                </label>
              </div>
            ))}
          </div>
          <p className="water-settings-hint" role={productProblem ? "alert" : undefined}>{productProblem
            || "Prices are set under Stock. Recorded orders keep the price they were sold at."}</p>
        </fieldset>

        <dl className="water-payments-totals water-settings-fixed" aria-label="Fixed settings">
          <div><dt>Currency</dt><dd>{settings.currency}</dd></div>
          <div><dt>Time zone</dt><dd>Ghana time ({settings.timeZone})</dd></div>
        </dl>

        <div className="water-settings-actions">
          <PortalAction type="submit" className="admin-primary" icon={faFloppyDisk}
            label={saving ? "Saving…" : "Save settings"} disabled={!canSave} />
        </div>
      </form>
    </section>
  );
}
