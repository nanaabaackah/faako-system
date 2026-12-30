import React from "react";

const Field = ({ id, label, hint, full = false, children }) => (
  <label className={`supplier-field${full ? " supplier-field--full" : ""}`} htmlFor={id}>
    <span>{label}</span>
    {children}
    {hint ? <small>{hint}</small> : null}
  </label>
);

// Supplier details. Payment details are a separate block (PaymentFields), because
// the API masks them until an Owner or Admin reveals them (D3).
export default function SupplierFormFields({ form, onChange, idPrefix, disabled = false }) {
  const fieldId = (name) => `${idPrefix}-${name}`;
  const bind = (name) => ({
    id: fieldId(name),
    value: form[name],
    disabled,
    onChange: (event) => onChange(name, event.target.value),
  });

  return (
    <div className="supplier-form-sections">
      <fieldset className="supplier-form-section">
        <legend>Supplier</legend>
        <div className="supplier-field-grid">
          <Field id={fieldId("name")} label="Supplier name" full>
            <input type="text" required maxLength={200} autoComplete="organization" {...bind("name")} />
          </Field>
          <Field id={fieldId("contactName")} label="Contact person">
            <input type="text" maxLength={200} autoComplete="name" {...bind("contactName")} />
          </Field>
          <Field id={fieldId("phone")} label="Phone">
            <input type="tel" maxLength={80} autoComplete="tel" {...bind("phone")} />
          </Field>
          <Field id={fieldId("email")} label="Email">
            <input type="email" maxLength={254} autoComplete="email" {...bind("email")} />
          </Field>
          <Field id={fieldId("leadTimeDays")} label="Lead time (days)" hint="Whole days, up to 365.">
            <input type="number" min="0" max="365" step="1" inputMode="numeric" {...bind("leadTimeDays")} />
          </Field>
          <Field id={fieldId("address")} label="Address" full>
            <input type="text" maxLength={500} autoComplete="street-address" {...bind("address")} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="supplier-form-section">
        <legend>What they supply</legend>
        <div className="supplier-field-grid">
          <Field
            id={fieldId("suppliedItemsText")}
            label="Supplied items"
            hint="One per line. Used to suggest product links; nothing is linked until you apply it."
            full
          >
            <textarea rows={4} placeholder={"Foil balloons\nParty hats"} {...bind("suppliedItemsText")} />
          </Field>
          <Field id={fieldId("notes")} label="Internal notes" full>
            <textarea rows={3} maxLength={2000} placeholder="Payment terms, pickup instructions" {...bind("notes")} />
          </Field>
        </div>
      </fieldset>
    </div>
  );
}

export function PaymentFields({ form, onChange, idPrefix, disabled = false }) {
  const fieldId = (name) => `${idPrefix}-${name}`;
  const bind = (name) => ({
    id: fieldId(name),
    value: form[name],
    disabled,
    autoComplete: "off",
    onChange: (event) => onChange(name, event.target.value),
  });
  return (
    <div className="supplier-field-grid">
      <Field id={fieldId("bankName")} label="Bank">
        <input type="text" maxLength={160} {...bind("bankName")} />
      </Field>
      <Field id={fieldId("bankAccount")} label="Account number">
        <input type="text" maxLength={160} {...bind("bankAccount")} />
      </Field>
      <Field id={fieldId("mobileMoneyNumber")} label="Mobile Money number">
        <input type="text" maxLength={80} inputMode="tel" {...bind("mobileMoneyNumber")} />
      </Field>
    </div>
  );
}
