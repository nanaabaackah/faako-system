import { InlineNotice, SelectField, TextareaField, TextField } from "@faako/ui";
import Button from "./ActionButton.jsx";
import BuilderDisclosure from "./BuilderDisclosure.jsx";
import AccreditationsEditor from "./AccreditationsEditor.jsx";
import EditorialFields from "./EditorialFields.jsx";
import ImagePlacements from "./ImagePlacements.jsx";
import RichTextField from "./RichTextField.jsx";
import { sectionsForPage } from "../lib/pagePresentation.js";

const genericEntryPages = new Set(["about", "faqs", "privacy", "cookies"]);

function EntriesEditor({ body, change }) {
  return <section className="twe-cms-entry-editor" aria-label="Section entries">
    {(body.entries || []).map((entry, index) => <BuilderDisclosure
      key={index}
      title={entry.heading || `Entry ${index + 1}`}
      detail={`${index + 1} of ${body.entries.length}`}
      initiallyOpen={!entry.heading}
    >
      <fieldset className="cms-editor-group">
        <legend>Section entry</legend>
        <TextareaField label="Title / question" value={entry.heading || ""} maxLength={160} required
          onChange={event => change("entries", body.entries.map((item, i) => i === index ? { ...item, heading: event.target.value } : item))} />
        <RichTextField label="Text / answer" value={entry.text || ""} maxLength={2000} required
          onChange={event => change("entries", body.entries.map((item, i) => i === index ? { ...item, text: event.target.value } : item))} />
        <TextareaField label="Attribution (where applicable)" value={entry.attribution || ""} maxLength={160}
          onChange={event => change("entries", body.entries.map((item, i) => i === index ? { ...item, attribution: event.target.value } : item))} />
        <Button type="button" onClick={() => change("entries", body.entries.filter((_, i) => i !== index))}>
          Remove entry {index + 1}
        </Button>
      </fieldset>
    </BuilderDisclosure>)}
    <Button type="button" disabled={(body.entries || []).length >= 30}
      onClick={() => change("entries", [...(body.entries || []), { heading: "", text: "", attribution: "" }])}>
      Add entry
    </Button>
  </section>;
}

export default function PageSectionEditors({ page, body, change, api, session, onNavigate }) {
  return <section className="cms-page-sections" aria-label="Website sections">
    {sectionsForPage(page).map((section, index) => {
      const hasEntryCollection = genericEntryPages.has(page) && section.collection === "entries";
      const hasContactDetails = page === "contact" && section.id === "contact-details";
      const hasLocalControls = Boolean(index === 0 || section.fieldKeys?.length || section.imageSlots?.length || section.reviews || hasEntryCollection || hasContactDetails);
      if (!hasLocalControls && !section.sharedPage) return null;
      return <div key={section.id} className="twe-cms-anchor" data-cms-section={section.id} tabIndex={-1}>
        <BuilderDisclosure title={section.label} detail={`${index + 1} of ${sectionsForPage(page).length}`} initiallyOpen={index === 0}>
          {index === 0 && <fieldset className="cms-editor-group">
            <legend>{page === "footer" ? "Footer description" : "Page introduction"}</legend>
            {page !== "footer" && <TextField
              label="Heading"
              value={body.heading}
              maxLength={120}
              required
              onChange={event => change("heading", event.target.value)}
            />}
            <RichTextField
              label="Body text"
              value={body.body}
              maxLength={6000}
              rows={6}
              onChange={event => change("body", event.target.value)}
            />
          </fieldset>}
          {section.sharedPage && <InlineNotice
            title={`Shared content from ${section.sharedPage.replaceAll("-", " ")}`}
            message="This section has one authoritative record. Changes there can affect this page and other website locations."
            dismissible={false}
          />}
          {section.sharedPage && <Button type="button" variant="ghost" onClick={() => onNavigate(section.sharedPage)}>Open authoritative editor</Button>}
          {section.fieldKeys?.length > 0 && <EditorialFields
            page={page} body={body} change={change} fieldKeys={section.fieldKeys} showReviews={section.reviews === true}
          />}
          {page === "home" && section.id === "hero" && <>
            <TextField label="Primary button" value={body.ctaLabel} maxLength={60}
              onChange={event => change("ctaLabel", event.target.value)} />
            <SelectField label="Primary button destination" value={body.ctaPath}
              onChange={event => change("ctaPath", event.target.value)}>
              <option value="/#plan">Plan a trip</option><option value="/about">About</option>
              <option value="/services">Services</option><option value="/packages">Packages</option>
              <option value="/journal">Journal</option><option value="/contact">Contact</option>
              <option value="/how-it-works">How it works</option><option value="/travel-footprint">Travel footprint</option>
            </SelectField>
          </>}
          {hasContactDetails && <>
            <TextField label="Official email" type="email" value={body.contactEmail}
              onChange={event => change("contactEmail", event.target.value)} />
            <TextField label="Official phone" type="tel" value={body.contactPhone} maxLength={40}
              onChange={event => change("contactPhone", event.target.value)} />
          </>}
          {section.reviews && !section.fieldKeys?.length && <EditorialFields
            page={page} body={body} change={change} fieldKeys={[]} showReviews
          />}
          {section.imageSlots?.length > 0 && <ImagePlacements
            page={page} body={body} change={change} api={api} session={session}
            slotIds={section.imageSlots} includeCollections={false} title={`${section.label} image`}
          />}
          {hasEntryCollection && <EntriesEditor body={body} change={change} />}
          {page === "about" && section.collection === "accreditations" && <AccreditationsEditor api={api} session={session} body={body} change={change} />}
        </BuilderDisclosure>
      </div>;
    })}
  </section>;
}
