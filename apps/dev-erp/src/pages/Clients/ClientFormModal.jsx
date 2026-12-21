import { useState } from "react";
import { ERPPrimaryAction, ERPSecondaryAction } from "@faako/ui";

const FIELDS = [
  { name: "name", label: "Client or business name", required: true, maxLength: 180 },
  { name: "contactName", label: "Contact person", maxLength: 180 },
  { name: "email", label: "Email", type: "email", maxLength: 254 },
  { name: "phone", label: "Phone", type: "tel", maxLength: 80 },
];

export default function ClientFormModal({ client = null, initial = {}, title, onSave, onClose }) {
  const [form, setForm] = useState(() => {
    const source = client ?? initial;
    return Object.fromEntries(["name", "contactName", "email", "phone", "address", "notes"].map((field) => [field, source[field] || ""]));
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(form);
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <button className="modal-dismiss" type="button" aria-label="Close client form" onClick={onClose} disabled={saving} />
      <article className="modal-card" role="dialog" aria-modal="true" aria-labelledby="client-form-title">
        <div className="modal-header"><h3 id="client-form-title">{title ?? (client ? "Edit client" : "Add client")}</h3></div>
        {error ? <div className="notice is-error" role="alert">{error}</div> : null}
        <form className="stack" onSubmit={submit}>
          <div className="clients-form-grid">
            {FIELDS.map(({ name, label, ...input }) => (
              <label className="form-field" key={name}>
                <span>{label}</span>
                <input className="input" name={name} value={form[name]} onChange={update} {...input} />
              </label>
            ))}
          </div>
          <label className="form-field"><span>Address</span><textarea className="input" name="address" maxLength={500} value={form.address} onChange={update} /></label>
          <label className="form-field"><span>Notes (only your team sees these)</span><textarea className="input" name="notes" maxLength={4000} value={form.notes} onChange={update} /></label>
          <div className="header-actions">
            <ERPSecondaryAction onClick={onClose} disabled={saving}>Cancel</ERPSecondaryAction>
            <ERPPrimaryAction type="submit" loading={saving} loadingLabel="Saving">{client ? "Save changes" : "Add client"}</ERPPrimaryAction>
          </div>
        </form>
      </article>
    </div>
  );
}
