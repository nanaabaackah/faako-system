import { AnimatedLoadingState, ERPNotice, ERPSecondaryAction, ErpPanel, ErpPanelHeader, SelectField, StackGroup, TextField } from "@faako/ui";
import { FiPlus } from "react-icons/fi";
import { PORTFOLIO_CONTACT_ICON_KEYS } from "@faako/validation/portfolio-content";
import { DraftSelect, DraftText, RecordList, SaveStatus, StringList } from "./PortfolioFields";
import { DraftImage } from "./PortfolioImageField";
import { usePortfolioDraft } from "./usePortfolioDraft";
import "./Portfolio.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CONTACT_ICON_NAMES = { BsLinkedin: "LinkedIn", CalendarTick: "Calendar", DocumentDownload: "Download", SiGithub: "GitHub", SiGmail: "Email" };
const LIST_NAMES = { blogPosts: "Articles", certificates: "Certificates", education: "Education", projects: "Projects", services: "Services", skills: "Skills", stackColumns: "Stack" };
const STAT_KINDS = [["value", "A fixed figure"], ["experience", "Years worked (calculated)"], ["organizations", "Live systems (counted)"]];

function Stats({ draft }) {
  const path = ["home", "stats"];
  const stats = draft.content.home.stats;
  const setStat = (index, stat) => draft.update([...path, index], stat);
  return (
    <fieldset className="portfolio-list">
      <legend>Figures</legend>
      {stats.map((stat, index) => {
        const kind = stat.dynamicValue || "value";
        return (
          <div className="portfolio-record" key={index}>
            <div className="portfolio-record__fields">
              <TextField fieldClassName="form-field" label={`Figure ${index + 1} label`} value={stat.label} error={draft.issueAt([...path, index, "label"])}
                onChange={(event) => setStat(index, { ...stat, label: event.target.value })} />
              <SelectField fieldClassName="form-field" label="Shows" value={kind}
                onChange={(event) => setStat(index, event.target.value === "value" ? { value: "", label: stat.label } : { dynamicValue: event.target.value, label: stat.label })}>
                {STAT_KINDS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </SelectField>
              {kind === "value" ? <DraftText draft={draft} path={[...path, index, "value"]} label="Figure" /> : null}
            </div>
            <ERPSecondaryAction onClick={() => draft.update(path, stats.filter((_, position) => position !== index))}>Remove figure</ERPSecondaryAction>
          </div>
        );
      })}
      <ERPSecondaryAction icon={<FiPlus aria-hidden="true" />} onClick={() => draft.update(path, [...stats, { value: "", label: "" }])}>Add figure</ERPSecondaryAction>
    </fieldset>
  );
}

function AboutRows({ draft }) {
  return draft.content.about.rows.map((row, index) => {
    const path = ["about", "rows", index];
    return (
      <div className="portfolio-record" key={index}>
        <DraftText draft={draft} path={[...path, "label"]} label={`Row ${index + 1} heading`} />
        {row.contentList ? <p className="muted">Shows the {LIST_NAMES[row.contentList]} list.</p> : null}
        {typeof row.content === "string" ? <DraftText draft={draft} path={[...path, "content"]} label="Text" multiline /> : null}
        {Array.isArray(row.content) ? <StringList draft={draft} path={[...path, "content"]} label="Lines" itemLabel="Line" addLabel="Add line" /> : null}
        {row.sideList ? <p className="muted">Beside it: the {LIST_NAMES[row.sideList]} list, under “{row.sideTitle}”.</p> : null}
      </div>
    );
  });
}

function SearchListing({ draft, page, name }) {
  return (
    <div className="portfolio-record__fields">
      <DraftText draft={draft} path={["pageSeo", page, "title"]} label={`${name} page title in search results`} />
      <DraftText draft={draft} path={["pageSeo", page, "description"]} label={`${name} page description in search results`} multiline rows={2} />
    </div>
  );
}

export default function PortfolioProfile() {
  const draft = usePortfolioDraft();
  return (
    <section className="page portfolio-page">
      <header className="page-header"><div><h1>Profile</h1></div></header>
      {draft.status === "loading" ? <AnimatedLoadingState compact className="panel" title="Loading the profile" message="" /> : null}
      {draft.status === "error" ? <ERPNotice tone="error" title="Portfolio unavailable" message={draft.message} /> : null}
      {draft.status === "empty" ? <ERPNotice tone="info" title="No draft yet" message="Import the site content from Portfolio > Overview first." /> : null}
      {draft.status === "ready" ? (
        <>
          <SaveStatus draft={draft} />
          <ErpPanel>
            <ErpPanelHeader title="Home introduction" />
            <StackGroup>
              <div className="portfolio-record__fields">
                <DraftText draft={draft} path={["home", "heroTitle"]} label="Greeting" />
                <DraftText draft={draft} path={["home", "heroSubtitle"]} label="Role" />
              </div>
              <DraftText draft={draft} path={["home", "blurbTitle"]} label="Introduction" multiline />
              <DraftText draft={draft} path={["home", "blurbBody"]} label="Follow-up line" multiline />
              <div className="portfolio-record__fields">
                <DraftImage draft={draft} path={["home", "portraitImage"]} label="Portrait image" />
                <DraftText draft={draft} path={["home", "experienceStart", "year"]} label="Working since (year)" type="number" />
                <DraftSelect draft={draft} path={["home", "experienceStart", "monthIndex"]} label="Working since (month)" numeric
                  options={MONTHS.map((month, index) => [String(index), month])} />
              </div>
              <SearchListing draft={draft} page="/" name="Home" />
            </StackGroup>
          </ErpPanel>

          <ErpPanel>
            <ErpPanelHeader title="Statistics" />
            <StackGroup>
              <DraftText draft={draft} path={["home", "statsHeadline"]} label="Headline" multiline rows={2} />
              <DraftText draft={draft} path={["home", "statsIntro"]} label="Introduction" multiline />
              <Stats draft={draft} />
            </StackGroup>
          </ErpPanel>

          <ErpPanel>
            <ErpPanelHeader title="About page" />
            <StackGroup>
              <AboutRows draft={draft} />
              <StringList draft={draft} path={["about", "clarity", "leftLines"]} label="Closing section, left lines" itemLabel="Line" addLabel="Add line" />
              <div className="portfolio-record__fields">
                <DraftText draft={draft} path={["about", "clarity", "rightTop"]} label="Closing section, right top" />
                <DraftText draft={draft} path={["about", "clarity", "rightBottom"]} label="Closing section, right bottom" />
              </div>
              <StringList draft={draft} path={["about", "clarity", "centerLine"]} label="Closing section, centre lines" itemLabel="Line" addLabel="Add line" />
              <SearchListing draft={draft} page="/about" name="About" />
            </StackGroup>
          </ErpPanel>

          <ErpPanel>
            <ErpPanelHeader title="Contact" />
            <StackGroup>
              <DraftText draft={draft} path={["contact", "email"]} label="Email address" type="email" />
              <StringList draft={draft} path={["contact", "focusAreas"]} label="Topics to get in touch about" itemLabel="Topic" addLabel="Add topic" />
              <RecordList draft={draft} path={["contact", "links"]} label="Links" itemLabel="Link" addLabel="Add link"
                titleOf={(link) => link.label}
                newItem={() => ({ href: "https://", label: "", icon: "SiGithub" })}
                fields={[
                  { key: "label", label: "Label" },
                  { key: "href", label: "Address" },
                  { key: "icon", label: "Icon", options: PORTFOLIO_CONTACT_ICON_KEYS.map((key) => [key, CONTACT_ICON_NAMES[key] || key]) },
                ]} />
              <SearchListing draft={draft} page="/contact" name="Contact" />
            </StackGroup>
          </ErpPanel>
        </>
      ) : null}
    </section>
  );
}
