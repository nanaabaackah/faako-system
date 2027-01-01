import { AnimatedLoadingState, ERPNotice, ErpPanel, ErpPanelHeader, StackGroup } from "@faako/ui";
import { PORTFOLIO_HOME_ICON_KEYS } from "@faako/validation/portfolio-content";
import { DraftText, RecordList, SaveStatus, StringList } from "./PortfolioFields";
import { usePortfolioDraft } from "./usePortfolioDraft";
import "./Portfolio.css";

const ICON_NAMES = {
  FaCss3Alt: "CSS", HiOutlineCircleStack: "Stack", HiOutlineCubeTransparent: "Cube", HiOutlineMap: "Map", HiOutlineSwatch: "Swatch",
  SiExpress: "Express", SiFigma: "Figma", SiHtml5: "HTML", SiJavascript: "JavaScript", SiNodedotjs: "Node.js", SiOdoo: "Odoo",
  SiOpenai: "OpenAI", SiPostgresql: "PostgreSQL", SiPrisma: "Prisma", SiPython: "Python", SiReact: "React", SiTailwindcss: "Tailwind CSS", SiVuedotjs: "Vue",
};
const ICON_OPTIONS = PORTFOLIO_HOME_ICON_KEYS.map((key) => [key, ICON_NAMES[key] || key]);

export default function PortfolioExperience() {
  const draft = usePortfolioDraft();
  return (
    <section className="page portfolio-page">
      <header className="page-header"><div><h1>Experience & Skills</h1></div></header>
      {draft.status === "loading" ? <AnimatedLoadingState compact className="panel" title="Loading experience and skills" message="" /> : null}
      {draft.status === "error" ? <ERPNotice tone="error" title="Portfolio unavailable" message={draft.message} /> : null}
      {draft.status === "empty" ? <ERPNotice tone="info" title="No draft yet" message="Import the site content from Portfolio > Overview first." /> : null}
      {draft.status === "ready" ? (
        <>
          <SaveStatus draft={draft} />
          <ErpPanel>
            <ErpPanelHeader title="Home page" />
            <StackGroup>
              <RecordList draft={draft} path={["home", "experience"]} label="Experience timeline" itemLabel="Role" addLabel="Add role"
                titleOf={(item) => [item.role, item.company].filter(Boolean).join(", ")}
                newItem={() => ({ company: "", role: "", summary: "", date: "" })}
                fields={[{ key: "role", label: "Role" }, { key: "company", label: "Company" }, { key: "date", label: "Dates" }, { key: "summary", label: "Summary", multiline: true }]} />
              <RecordList draft={draft} path={["home", "services"]} label="Services" itemLabel="Service" addLabel="Add service"
                titleOf={(item) => item.title}
                newItem={() => ({ number: String(draft.content.home.services.length + 1).padStart(2, "0"), title: "", description: "", icon: "HiOutlineMap" })}
                fields={[{ key: "number", label: "Number" }, { key: "title", label: "Title" }, { key: "icon", label: "Icon", options: ICON_OPTIONS }, { key: "description", label: "Description", multiline: true }]} />
              <RecordList draft={draft} path={["home", "skills"]} label="Skills in the logo strip" itemLabel="Skill" addLabel="Add skill"
                titleOf={(item) => item.label}
                newItem={() => ({ label: "", icon: "SiReact" })}
                fields={[{ key: "label", label: "Name" }, { key: "icon", label: "Logo", options: ICON_OPTIONS }]} />
            </StackGroup>
          </ErpPanel>

          <ErpPanel>
            <ErpPanelHeader title="Résumé" />
            <StackGroup>
              <RecordList draft={draft} path={["resume", "experience"]} label="Experience" itemLabel="Role" addLabel="Add role"
                titleOf={(item) => [item.role, item.company].filter(Boolean).join(", ")}
                newItem={() => ({ role: "", company: "", meta: "", highlights: [""] })}
                fields={[{ key: "role", label: "Role" }, { key: "company", label: "Company" }, { key: "meta", label: "Dates and place" },
                  { key: "highlights", label: "Highlights", list: { itemLabel: "Highlight", addLabel: "Add highlight" } }]} />
              <RecordList draft={draft} path={["resume", "stats"]} label="Figures" itemLabel="Figure" addLabel="Add figure"
                titleOf={(item) => item.label}
                newItem={() => ({ value: "", label: "" })}
                fields={[{ key: "value", label: "Figure" }, { key: "label", label: "Label" }]} />
              <RecordList draft={draft} path={["resume", "skillGroups"]} label="Skill groups" itemLabel="Group" addLabel="Add group"
                titleOf={(item) => item.title}
                newItem={() => ({ title: "", items: [""] })}
                fields={[{ key: "title", label: "Group name" }, { key: "items", label: "Skills", list: { itemLabel: "Skill", addLabel: "Add skill" } }]} />
              <StringList draft={draft} path={["resume", "certifications"]} label="Certifications" itemLabel="Certification" addLabel="Add certification" />
              <RecordList draft={draft} path={["resume", "meta"]} label="Details at the top" itemLabel="Detail" addLabel="Add detail"
                titleOf={(item) => item.label}
                newItem={() => ({ label: "", value: "" })}
                fields={[{ key: "label", label: "Label" }, { key: "value", label: "Value" }]} />
              <div className="portfolio-record__fields">
                <DraftText draft={draft} path={["pageSeo", "/resume", "title"]} label="Résumé page title in search results" />
                <DraftText draft={draft} path={["pageSeo", "/resume", "description"]} label="Résumé page description in search results" multiline rows={2} />
              </div>
            </StackGroup>
          </ErpPanel>

          <ErpPanel>
            <ErpPanelHeader title="About page lists" />
            <StackGroup>
              <StringList draft={draft} path={["about", "services"]} label="Services" itemLabel="Service" addLabel="Add service" />
              {draft.content.about.stackColumns.map((_, column) => (
                <StringList key={column} draft={draft} path={["about", "stackColumns", column]} label={`Stack, column ${column + 1}`} itemLabel="Tool" addLabel="Add tool" />
              ))}
              <StringList draft={draft} path={["about", "skills"]} label="Skills" itemLabel="Skill" addLabel="Add skill" />
              <StringList draft={draft} path={["about", "certificates"]} label="Certificates" itemLabel="Certificate" addLabel="Add certificate" />
              <StringList draft={draft} path={["about", "education"]} label="Education" itemLabel="Line" addLabel="Add line" />
            </StackGroup>
          </ErpPanel>
        </>
      ) : null}
    </section>
  );
}
