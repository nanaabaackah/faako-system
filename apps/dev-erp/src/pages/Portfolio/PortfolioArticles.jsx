import { useState } from "react";
import { AnimatedLoadingState, ERPNotice, ErpPanel, ErpPanelHeader, SelectField, StackGroup } from "@faako/ui";
import { DraftText, RecordList, SaveStatus, StringList } from "./PortfolioFields";
import { usePortfolioDraft } from "./usePortfolioDraft";
import "./Portfolio.css";

// One article section. It edits the parts the section already has, like case study sections.
function ArticleSection({ draft, path, section }) {
  return (
    <div className="portfolio-record">
      <div className="portfolio-record__head"><strong>{section.title || section.id}</strong><span className="muted">#{section.id}</span></div>
      <DraftText draft={draft} path={[...path, "title"]} label="Heading" />
      {section.list ? <StringList draft={draft} path={[...path, "list"]} label="Points" itemLabel="Point" addLabel="Add point" /> : null}
      {section.cards ? (
        <RecordList draft={draft} path={[...path, "cards"]} label="Cards" itemLabel="Card" addLabel="Add card" titleOf={(card) => card.title}
          newItem={() => ({ title: "", detail: "" })} fields={[{ key: "title", label: "Title" }, { key: "tag", label: "Tag" }, { key: "detail", label: "Detail", multiline: true }]} />
      ) : null}
      {section.gallery ? (
        <RecordList draft={draft} path={[...path, "gallery"]} label="Gallery" itemLabel="Photo" addLabel="Add photo" titleOf={(photo) => photo.alt}
          newItem={() => ({ src: "", alt: "" })} fields={[{ key: "src", label: "Image", image: true }, { key: "alt", label: "Description for screen readers" }]} />
      ) : null}
    </div>
  );
}

function ArticlePage({ draft, index }) {
  const path = ["articlePages", index];
  const article = draft.content.articlePages[index];
  return (
    <StackGroup>
      <p className="muted">Address: /blog/{article.slug}</p>
      <div className="portfolio-record__fields">
        <DraftText draft={draft} path={[...path, "eyebrow"]} label="Label above the title" />
        <DraftText draft={draft} path={[...path, "title"]} label="Title" />
      </div>
      <DraftText draft={draft} path={[...path, "summary"]} label="Summary" multiline />
      <div className="portfolio-record__fields">
        <DraftText draft={draft} path={[...path, "seo", "title"]} label="Title in search results" />
        <DraftText draft={draft} path={[...path, "seo", "description"]} label="Description in search results" multiline rows={2} />
      </div>
      <StringList draft={draft} path={[...path, "tags"]} label="Tags" itemLabel="Tag" addLabel="Add tag" />
      <RecordList draft={draft} path={[...path, "quickFacts"]} label="Quick facts" itemLabel="Fact" addLabel="Add fact" titleOf={(item) => item.label}
        newItem={() => ({ label: "", value: "" })} fields={[{ key: "label", label: "Label" }, { key: "value", label: "Value" }]} />
      <fieldset className="portfolio-list">
        <legend>Sections</legend>
        {article.sections.map((section, sectionIndex) => <ArticleSection key={section.id} draft={draft} path={[...path, "sections", sectionIndex]} section={section} />)}
      </fieldset>
    </StackGroup>
  );
}

export default function PortfolioArticles() {
  const draft = usePortfolioDraft();
  const [articleIndex, setArticleIndex] = useState(0);
  return (
    <section className="page portfolio-page">
      <header className="page-header"><div><h1>Articles</h1></div></header>
      {draft.status === "loading" ? <AnimatedLoadingState compact className="panel" title="Loading articles" message="" /> : null}
      {draft.status === "error" ? <ERPNotice tone="error" title="Portfolio unavailable" message={draft.message} /> : null}
      {draft.status === "empty" ? <ERPNotice tone="info" title="No draft yet" message="Import the site content from Portfolio > Overview first." /> : null}
      {draft.status === "ready" ? (
        <>
          <SaveStatus draft={draft} />
          <ErpPanel>
            <ErpPanelHeader title="Blog page" />
            <StackGroup>
              <fieldset className="portfolio-list">
                <legend>Featured article</legend>
                <div className="portfolio-record__fields">
                  <DraftText draft={draft} path={["articles", "featured", "title"]} label="Title" />
                  <DraftText draft={draft} path={["articles", "featured", "date"]} label="Date" />
                  <DraftText draft={draft} path={["articles", "featured", "readTime"]} label="Reading time" />
                </div>
                <DraftText draft={draft} path={["articles", "featured", "summary"]} label="Summary" multiline />
                <StringList draft={draft} path={["articles", "featured", "highlights"]} label="Highlights" itemLabel="Highlight" addLabel="Add highlight" />
                <StringList draft={draft} path={["articles", "featured", "tags"]} label="Tags" itemLabel="Tag" addLabel="Add tag" />
              </fieldset>
              <RecordList draft={draft} path={["articles", "cards"]} label="Article cards" itemLabel="Card" addLabel="Add card" titleOf={(item) => item.title}
                newItem={() => ({ title: "", date: "", readTime: "", image: "", summary: "", takeaways: [""], tags: [""], cta: { label: "Read", href: "/blog" } })}
                fields={[{ key: "title", label: "Title" }, { key: "date", label: "Date" }, { key: "readTime", label: "Reading time" }, { key: "image", label: "Image", image: true },
                  { key: "cta.label", label: "Button text" }, { key: "cta.href", label: "Button address" }, { key: "summary", label: "Summary", multiline: true },
                  { key: "takeaways", label: "Takeaways", list: { itemLabel: "Takeaway", addLabel: "Add takeaway" } },
                  { key: "tags", label: "Tags", list: { itemLabel: "Tag", addLabel: "Add tag" } }]} />
              <StringList draft={draft} path={["articles", "quickNotes"]} label="Quick notes" itemLabel="Note" addLabel="Add note" />
              <RecordList draft={draft} path={["articles", "readingList"]} label="Reading list" itemLabel="Reading" addLabel="Add reading" titleOf={(item) => item.title}
                newItem={() => ({ title: "", source: "", href: "https://" })}
                fields={[{ key: "title", label: "Title" }, { key: "source", label: "Source" }, { key: "href", label: "Address" }]} />
              <div className="portfolio-record__fields">
                <DraftText draft={draft} path={["pageSeo", "/blog", "title"]} label="Blog page title in search results" />
                <DraftText draft={draft} path={["pageSeo", "/blog", "description"]} label="Blog page description in search results" multiline rows={2} />
              </div>
            </StackGroup>
          </ErpPanel>

          <ErpPanel>
            <ErpPanelHeader title="Article pages" />
            <StackGroup>
              <SelectField fieldClassName="form-field" label="Article" value={String(articleIndex)} onChange={(event) => setArticleIndex(Number(event.target.value))}>
                {draft.content.articlePages.map((article, index) => <option key={article.slug} value={String(index)}>{article.title}</option>)}
              </SelectField>
              <ArticlePage key={articleIndex} draft={draft} index={articleIndex} />
            </StackGroup>
          </ErpPanel>
        </>
      ) : null}
    </section>
  );
}
