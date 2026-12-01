import { InlineNotice, SelectField, TextField } from "@faako/ui";
import Button from "./ActionButton.jsx";
import BuilderDisclosure from "./BuilderDisclosure.jsx";
import EditorialFields from "./EditorialFields.jsx";
import ImagePlacements from "./ImagePlacements.jsx";
import { sectionsForPage } from "../lib/pagePresentation.js";

export default function PageSectionEditors({ page, body, change, api, session, onNavigate }) {
  return <section className="cms-page-sections" aria-label="Website sections">
    {sectionsForPage(page).map((section, index) => {
      const hasLocalControls = Boolean(section.fieldKeys?.length || section.imageSlots?.length || section.reviews);
      if (!hasLocalControls && !section.sharedPage) return null;
      return <div key={section.id} className="twe-cms-anchor" data-cms-section={section.id} tabIndex={-1}>
        <BuilderDisclosure title={section.label} detail={`${index + 1} of ${sectionsForPage(page).length}`} initiallyOpen={index === 0}>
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
          {page === "contact" && section.id === "contact-details" && <>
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
        </BuilderDisclosure>
      </div>;
    })}
  </section>;
}
