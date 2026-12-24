import { useEffect, useState } from "react";
import { AnimatedLoadingState, ERPFieldGroup, ERPNotice, ERPPrimaryAction, ErpPanel, SelectField } from "@faako/ui";
import { apiGet, apiPatch } from "../../api/client";
import { useTransientToast } from "../../hooks/useTransientToast";
import { DEFAULT_INVOICE_POLICY_NOTES } from "../../utils/invoiceNotes";

const PAGES = {
  organisation: {
    title: "Organisation",
    note: "These details appear on new invoices. Invoices you have already sent keep the details they were sent with.",
    fields: [
      { name: "businessName", label: "Business name", maxLength: 180 },
      { name: "email", label: "Email", type: "email", maxLength: 254 },
      { name: "phone", label: "Phone", type: "tel", maxLength: 80 },
      { name: "registrationNumber", label: "Registration number", maxLength: 80 },
      { name: "taxNumber", label: "Tax number", maxLength: 80 },
      { name: "address", label: "Address", rows: 3, maxLength: 500 },
    ],
  },
  finance: {
    title: "Finance",
    note: "New invoices start with these values. You can still change them on each invoice.",
    fields: [
      { name: "defaultCurrency", label: "Currency", options: [["", "CAD (default)"], ["CAD", "CAD"], ["GHS", "GHS"]] },
      { name: "defaultTaxRate", label: "Tax rate (%)", type: "number", min: 0, max: 100, step: "0.01", placeholder: "0" },
      { name: "paymentTermsDays", label: "Days until payment is due", type: "number", min: 0, max: 365, step: 1, placeholder: "14" },
      { name: "invoicePrefix", label: "Invoice number prefix", maxLength: 8, placeholder: "INV", hint: "A new prefix starts its own numbering. Existing invoice numbers do not change." },
      { name: "paymentInstructions", label: "Payment instructions", rows: 4, maxLength: 1500, hint: "For example, bank or mobile money details. Clients see this on their invoice." },
      { name: "invoiceNotes", label: "Invoice notes", rows: 6, maxLength: 4000, placeholder: DEFAULT_INVOICE_POLICY_NOTES },
    ],
  },
};

const toForm = (fields, profile) => Object.fromEntries(fields.map(({ name }) => [name, String(profile[name] ?? "")]));

const ProfileForm = ({ page }) => {
  const { title, note, fields } = PAGES[page];
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState({});
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ tone: "", message: "" });
  useTransientToast({ id: "profile-settings", feedback, setFeedback, consumeTones: ["success", "error"] });

  const show = (profile) => {
    setSaved(toForm(fields, profile));
    setForm(toForm(fields, profile));
  };
  useEffect(() => {
    let active = true;
    apiGet("/api/settings/organisation", { fallbackMessage: "Unable to load these settings" })
      .then(({ profile }) => {
        if (!active) return;
        setSaved(toForm(fields, profile));
        setForm(toForm(fields, profile));
      })
      .catch((error) => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [fields]);

  const setValue = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const update = (event) => setValue(event.target.name, event.target.value);
  // Only this page's fields are sent, and only those that differ from what was saved.
  const changed = saved ? Object.fromEntries(fields.filter(({ name }) => form[name] !== saved[name]).map(({ name }) => [name, form[name]])) : {};

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const { profile } = await apiPatch("/api/settings/organisation", changed, { fallbackMessage: "Unable to save these settings" });
      show(profile);
      setFeedback({ tone: "success", message: "Settings saved." });
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="page">
      <header className="page-header"><div><h1>{title}</h1></div></header>
      {loadError ? <ERPNotice tone="error" title="Settings unavailable" message={loadError} /> : null}
      {!saved && !loadError ? <AnimatedLoadingState compact className="panel" title="Loading settings" message="" /> : null}
      {saved ? (
        <ErpPanel>
          <p className="muted">{note}</p>
          <form className="settings-form" onSubmit={submit}>
            {fields.map(({ name, label, hint, options, rows, ...input }) => {
              if (options) {
                return (
                  <SelectField key={name} fieldClassName="form-field" label={label} name={name} value={form[name]} onChangeValue={(value) => setValue(name, value)} disabled={saving}>
                    {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                  </SelectField>
                );
              }
              const Field = rows ? "textarea" : "input";
              return (
                <ERPFieldGroup key={name} className={`form-field ${rows ? "is-wide" : ""}`} label={label}>
                  <Field className="input" name={name} rows={rows} value={form[name]} onChange={update} disabled={saving} {...input} />
                  {hint ? <span className="muted">{hint}</span> : null}
                </ERPFieldGroup>
              );
            })}
            <div className="header-actions is-wide">
              <ERPPrimaryAction type="submit" loading={saving} loadingLabel="Saving..." disabled={!Object.keys(changed).length}>Save</ERPPrimaryAction>
            </div>
          </form>
        </ErpPanel>
      ) : null}
    </section>
  );
};

// A key per page, so one page's unsaved text never carries into the other.
export default function ProfileSettings({ page }) {
  return <ProfileForm key={page} page={page} />;
}
