import { useState } from "react";
import { AnimatedLoadingState, ERPNotice, ErpPanel, ErpPanelHeader, SelectField, StackGroup } from "@faako/ui";
import { DraftText, RecordList, SaveStatus, StringList } from "./PortfolioFields";
import { DraftImage } from "./PortfolioImageField";
import { usePortfolioDraft } from "./usePortfolioDraft";
import "./Portfolio.css";

const labelValue = [{ key: "label", label: "Label" }, { key: "value", label: "Value" }];
const valueLabel = [{ key: "value", label: "Figure" }, { key: "label", label: "Label" }];

// One case study section. It edits the parts the section already has; adding or
// removing a part changes the page layout, so that stays a developer change for now.
function CaseSection({ draft, path, section }) {
  return (
    <div className="portfolio-record">
      <div className="portfolio-record__head"><strong>{section.title || section.id}</strong><span className="muted">#{section.id}</span></div>
      <div className="portfolio-record__fields">
        <DraftText draft={draft} path={[...path, "title"]} label="Heading" />
        <DraftImage draft={draft} path={[...path, "image"]} label="Image" />
      </div>
      {section.summary !== undefined ? <DraftText draft={draft} path={[...path, "summary"]} label="Summary" multiline /> : null}
      {section.list ? <StringList draft={draft} path={[...path, "list"]} label="Points" itemLabel="Point" addLabel="Add point" /> : null}
      {section.cards ? (
        <RecordList draft={draft} path={[...path, "cards"]} label="Cards" itemLabel="Card" addLabel="Add card" titleOf={(card) => card.title}
          newItem={() => ({ title: "", detail: "" })} fields={[{ key: "title", label: "Title" }, { key: "detail", label: "Detail", multiline: true }]} />
      ) : null}
      {section.compare ? (
        <div className="portfolio-record__fields">
          <div className="portfolio-list">
            <DraftText draft={draft} path={[...path, "compare", "beforeLabel"]} label="Before heading" />
            <StringList draft={draft} path={[...path, "compare", "before"]} label="Before" itemLabel="Before point" addLabel="Add point" />
          </div>
          <div className="portfolio-list">
            <DraftText draft={draft} path={[...path, "compare", "afterLabel"]} label="After heading" />
            <StringList draft={draft} path={[...path, "compare", "after"]} label="After" itemLabel="After point" addLabel="Add point" />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Diagram({ draft, path, diagram }) {
  return (
    <div className="portfolio-record">
      <div className="portfolio-record__head"><strong>{diagram.title}</strong><span className="muted">Layout stays as it is</span></div>
      <div className="portfolio-record__fields">
        <DraftText draft={draft} path={[...path, "title"]} label="Title" />
        <DraftText draft={draft} path={[...path, "ariaLabel"]} label="Description for screen readers" />
      </div>
      <DraftText draft={draft} path={[...path, "caption"]} label="Caption" multiline rows={2} />
      <div className="portfolio-record__fields">
        {diagram.nodes.map((node, index) => (
          <DraftText key={node.id} draft={draft} path={[...path, "nodes", index, "label"]} label={`Box: ${node.id}`} />
        ))}
      </div>
    </div>
  );
}

function CaseStudy({ draft, index }) {
  const path = ["caseStudies", index];
  const study = draft.content.caseStudies[index];
  return (
    <StackGroup>
      <p className="muted">Address: /projects/{study.slug}</p>
      <div className="portfolio-record__fields">
        <DraftText draft={draft} path={[...path, "eyebrow"]} label="Label above the title" />
        <DraftText draft={draft} path={[...path, "title"]} label="Title" />
      </div>
      <DraftText draft={draft} path={[...path, "summary"]} label="Summary" multiline />
      <div className="portfolio-record__fields">
        <DraftText draft={draft} path={[...path, "seo", "title"]} label="Title in search results" />
        <DraftText draft={draft} path={[...path, "seo", "description"]} label="Description in search results" multiline rows={2} />
      </div>
      <div className="portfolio-record__fields">
        <DraftImage draft={draft} path={[...path, "heroImage"]} label="Main image" />
        <DraftImage draft={draft} path={[...path, "discoveryImage"]} label="Discovery image" />
      </div>
      <StringList draft={draft} path={[...path, "supportingImages"]} label="Supporting images" itemLabel="Supporting image" addLabel="Add image" image />
      <StringList draft={draft} path={[...path, "pills"]} label="Tags" itemLabel="Tag" addLabel="Add tag" />
      <RecordList draft={draft} path={[...path, "heroFacts"]} label="Key facts" itemLabel="Fact" addLabel="Add fact" titleOf={(item) => item.label} newItem={() => ({ label: "", value: "" })} fields={labelValue} />
      <RecordList draft={draft} path={[...path, "atAGlance"]} label="At a glance" itemLabel="Item" addLabel="Add item" titleOf={(item) => item.label} newItem={() => ({ label: "", value: "" })} fields={labelValue} />
      <RecordList draft={draft} path={[...path, "stats"]} label="Results" itemLabel="Result" addLabel="Add result" titleOf={(item) => item.label} newItem={() => ({ value: "", label: "" })} fields={valueLabel} />
      <StringList draft={draft} path={[...path, "challenges"]} label="Challenges" itemLabel="Challenge" addLabel="Add challenge" />
      <fieldset className="portfolio-list">
        <legend>Showcase</legend>
        <div className="portfolio-record__fields">
          <DraftText draft={draft} path={[...path, "storefrontShowcase", "label"]} label="Label" />
          <DraftImage draft={draft} path={[...path, "storefrontShowcase", "image"]} label="Showcase image" />
        </div>
        <DraftText draft={draft} path={[...path, "storefrontShowcase", "headline"]} label="Headline" multiline rows={2} />
        <StringList draft={draft} path={[...path, "storefrontShowcase", "paragraphs"]} label="Paragraphs" itemLabel="Paragraph" addLabel="Add paragraph" />
      </fieldset>
      <fieldset className="portfolio-list">
        <legend>Sections</legend>
        {study.sections.map((section, sectionIndex) => <CaseSection key={section.id} draft={draft} path={[...path, "sections", sectionIndex]} section={section} />)}
      </fieldset>
      {study.diagrams?.length ? (
        <fieldset className="portfolio-list">
          <legend>Diagrams</legend>
          {study.diagrams.map((diagram, diagramIndex) => <Diagram key={diagram.id} draft={draft} path={[...path, "diagrams", diagramIndex]} diagram={diagram} />)}
        </fieldset>
      ) : null}
      <RecordList draft={draft} path={[...path, "actions"]} label="Buttons" itemLabel="Button" addLabel="Add button" titleOf={(item) => item.label}
        newItem={() => ({ label: "", href: "/contact" })}
        fields={[{ key: "label", label: "Label" }, { key: "href", label: "Address" }, { key: "external", label: "Opens another site", checkbox: true }]} />
    </StackGroup>
  );
}

export default function PortfolioProjects() {
  const draft = usePortfolioDraft();
  const [studyIndex, setStudyIndex] = useState(0);
  return (
    <section className="page portfolio-page">
      <header className="page-header"><div><h1>Projects & Case Studies</h1></div></header>
      {draft.status === "loading" ? <AnimatedLoadingState compact className="panel" title="Loading projects" message="" /> : null}
      {draft.status === "error" ? <ERPNotice tone="error" title="Portfolio unavailable" message={draft.message} /> : null}
      {draft.status === "empty" ? <ERPNotice tone="info" title="No draft yet" message="Import the site content from Portfolio > Overview first." /> : null}
      {draft.status === "ready" ? (
        <>
          <SaveStatus draft={draft} />
          <ErpPanel>
            <ErpPanelHeader title="Project cards" />
            <StackGroup>
              <RecordList draft={draft} path={["home", "projects"]} label="On the Home page" itemLabel="Project" addLabel="Add project" titleOf={(item) => item.title}
                newItem={() => ({ title: "", summary: "", stack: "", category: "", href: "/projects", image: "", cta: "View project" })}
                fields={[{ key: "title", label: "Title" }, { key: "category", label: "Category" }, { key: "stack", label: "Stack" }, { key: "href", label: "Address" },
                  { key: "image", label: "Image", image: true }, { key: "cta", label: "Button text" }, { key: "summary", label: "Summary", multiline: true }]} />
              <RecordList draft={draft} path={["projectsPage", "projects"]} label="On the Projects page" itemLabel="Project" addLabel="Add project" titleOf={(item) => item.title}
                newItem={() => ({ title: "", summary: "", impact: "", stack: "", track: "", badge: "", href: "/projects", image: "", cta: "View project" })}
                fields={[{ key: "title", label: "Title" }, { key: "track", label: "Track" }, { key: "badge", label: "Badge" }, { key: "stack", label: "Stack" },
                  { key: "href", label: "Address" }, { key: "image", label: "Image", image: true }, { key: "cta", label: "Button text" },
                  { key: "impact", label: "Impact", multiline: true }, { key: "summary", label: "Summary", multiline: true }]} />
              <RecordList draft={draft} path={["resume", "projectHighlights"]} label="On the Résumé" itemLabel="Project" addLabel="Add project" titleOf={(item) => item.name}
                newItem={() => ({ name: "", summary: "", stack: "", href: "/projects", image: "" })}
                fields={[{ key: "name", label: "Name" }, { key: "stack", label: "Stack" }, { key: "href", label: "Address" }, { key: "image", label: "Image", image: true },
                  { key: "summary", label: "Summary", multiline: true }, { key: "external", label: "Opens another site", checkbox: true }]} />
              <RecordList draft={draft} path={["about", "projects"]} label="On the About page" itemLabel="Project" addLabel="Add project" titleOf={(item) => item.label}
                newItem={() => ({ label: "", href: "/projects" })} fields={[{ key: "label", label: "Text" }, { key: "href", label: "Address" }]} />
              <div className="portfolio-record__fields">
                <DraftText draft={draft} path={["pageSeo", "/projects", "title"]} label="Projects page title in search results" />
                <DraftText draft={draft} path={["pageSeo", "/projects", "description"]} label="Projects page description in search results" multiline rows={2} />
              </div>
            </StackGroup>
          </ErpPanel>

          <ErpPanel>
            <ErpPanelHeader title="Case studies" />
            <StackGroup>
              <SelectField fieldClassName="form-field" label="Case study" value={String(studyIndex)} onChange={(event) => setStudyIndex(Number(event.target.value))}>
                {draft.content.caseStudies.map((study, index) => <option key={study.slug} value={String(index)}>{study.title}</option>)}
              </SelectField>
              <CaseStudy key={studyIndex} draft={draft} index={studyIndex} />
            </StackGroup>
          </ErpPanel>
        </>
      ) : null}
    </section>
  );
}
