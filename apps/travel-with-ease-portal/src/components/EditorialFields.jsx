import { TextField, TextareaField } from "@faako/ui";
import { editorialFields, editorialValues } from "../../../travel-with-ease-api/src/content/editorial-fields.js";
import RichTextField from "./RichTextField.jsx";
import BuilderDisclosure from "./BuilderDisclosure.jsx";

export default function EditorialFields({ page, body, change, fieldKeys = null, showReviews = fieldKeys === null }) {
  const fields = (editorialFields[page] || []).filter(field => !fieldKeys || fieldKeys.includes(field[0]));
  const values = editorialValues(page, body.editorialCopy);
  const grouped = new Map();
  for (const field of fields) {
    const label = field[1];
    const context = label.includes(" · ") ? label.split(" · ")[0] : "Page content";
    if (!grouped.has(context)) grouped.set(context, []);
    grouped.get(context).push(field);
  }
  return <>
    {fields.length > 0 && <section className="cms-editor-groups" aria-label="Page sections and labels">
      {[...grouped].map(([context, groupFields]) => (
        <BuilderDisclosure key={context} title={context} detail={groupFields.length + " fields"}>
          <fieldset className="cms-editor-group">
          <legend className="twe-visually-hidden">{context}</legend>
          {groupFields.map(([key, label, fallback]) => {
            const Field = key.endsWith("Body") || key === "companyDetails" ? RichTextField : fallback.length > 120 ? TextareaField : TextField;
            return <Field key={key} label={label} maxLength={2000} required
              value={body.editorialCopy?.[key] ?? values[key]}
              onChange={event => change("editorialCopy", { ...body.editorialCopy, [key]: event.target.value })} />;
          })}
          </fieldset>
        </BuilderDisclosure>
      ))}
    </section>}
    {page === "home" && showReviews && <section className="cms-editor-groups" aria-label="Traveller reviews">
      <h3>Traveller reviews</h3>
      <p>Reviews are added, featured and removed in Feedback &amp; Reviews, and publish on their own.</p>
    </section>}
  </>;
}
