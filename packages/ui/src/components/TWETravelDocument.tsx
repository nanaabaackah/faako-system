import type { ElementType, ReactNode } from "react";

export type TWETravelDocumentLayout = "classic" | "editorial" | "immersive" | string;

type DocumentProps = {
  as?: ElementType;
  children: ReactNode;
  className?: string;
  kind?: "proposal" | "pack";
  layout?: TWETravelDocumentLayout;
};

export function TWETravelDocument({
  as: Component = "article",
  children,
  className = "",
  kind = "proposal",
  layout = "editorial",
}: DocumentProps) {
  return <Component
    className={["twe-travel-document", className].filter(Boolean).join(" ")}
    data-cover-layout={layout}
    data-document-kind={kind}
    data-document-layout={layout}
    data-pack={kind === "pack" ? true : undefined}
  >{children}</Component>;
}

type SectionProps = {
  children: ReactNode;
  className?: string;
  headingLevel?: 2 | 3;
  id?: string;
  layout?: TWETravelDocumentLayout;
  tabIndex?: number;
  title: ReactNode;
};

export function TWETravelDocumentSection({
  children,
  className = "",
  headingLevel = 2,
  id,
  layout = "editorial",
  tabIndex,
  title,
}: SectionProps) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return <section
    className={["twe-travel-document__section", className].filter(Boolean).join(" ")}
    data-layout={layout}
    id={id}
    tabIndex={tabIndex}
  >
    <Heading>{title}</Heading>
    <div className="twe-travel-document__body">{children}</div>
  </section>;
}
