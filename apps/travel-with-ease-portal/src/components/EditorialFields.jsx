import { SelectField, TextField, TextareaField } from "@faako/ui";
import { editorialFields, editorialValues, approvedTravellerReviews } from "../../../travel-with-ease-api/src/content/editorial-fields.js";
import Button from "./ActionButton.jsx";
import RichTextField from "./RichTextField.jsx";
import BuilderDisclosure from "./BuilderDisclosure.jsx";

export default function EditorialFields({ page, body, change, fieldKeys = null, showReviews = fieldKeys === null }) {
  const fields = (editorialFields[page] || []).filter(field => !fieldKeys || fieldKeys.includes(field[0]));
  const values = editorialValues(page, body.editorialCopy);
  const reviews = body.reviews ?? approvedTravellerReviews;
  const grouped = new Map();
  for (const field of fields) {
    const label = field[1];
    const context = label.includes(" · ") ? label.split(" · ")[0] : "Page content";
    if (!grouped.has(context)) grouped.set(context, []);
    grouped.get(context).push(field);
  }
  const updateReview = (index, key, value) => change("reviews", reviews.map((review, i) => i === index ? { ...review, [key]: value } : review));
  const moveReview = (index, direction) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= reviews.length) return;
    const next = [...reviews];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    change("reviews", next);
  };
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
      {reviews.map((review, index) => <BuilderDisclosure key={index} title={"Review " + (index + 1)} initiallyOpen={!review.fullReview && !review.preview}>
        <fieldset className="cms-editor-group"><legend className="twe-visually-hidden">Review {index + 1}</legend>
        <RichTextField label="Full review" required maxLength={9000}
          value={review.fullReview ?? [review.preview, review.more].filter(Boolean).join("\n\n")}
          onChange={event => updateReview(index, "fullReview", event.target.value)} />
        <SelectField label="Star rating" value={review.rating ? String(review.rating) : ""}
          onChange={event => updateReview(index, "rating", event.target.value ? Number(event.target.value) : undefined)}>
          <option value="">Not rated</option>
          {[1, 2, 3, 4, 5].map(rating => <option key={rating} value={rating}>{rating} star{rating === 1 ? "" : "s"}</option>)}
        </SelectField>
        <div className="editor-actions">
          <Button type="button" disabled={index === 0} onClick={() => moveReview(index, -1)}>Move up</Button>
          <Button type="button" disabled={index === reviews.length - 1} onClick={() => moveReview(index, 1)}>Move down</Button>
        </div>
        <Button type="button" icon="close" onClick={() => change("reviews", reviews.filter((_, i) => i !== index))}>Remove review {index + 1}</Button>
      </fieldset></BuilderDisclosure>)}
      <Button type="button" icon="plus" disabled={reviews.length >= 30} onClick={() => change("reviews", [...reviews, { fullReview: "" }])}>Add review</Button>
    </section>}
  </>;
}
