# @faako/validation

Framework-independent Zod schemas for shared form, API-input, and integration
boundaries.

## Usage

Import a schema at the narrow boundary that receives untrusted input. Exported
TypeScript aliases are inferred from their corresponding schema declarations.
Extend schemas locally when an application intentionally accepts additional
fields.

Unknown object fields are stripped. Server-managed fields are not declared.

## Portfolio content

`@faako/validation/portfolio-content` defines the byNana portfolio's editable
content as one plain-data document (version 1). The portfolio builds from it,
and Dev ERP stores, edits and publishes it. Unlike the form schemas, it refuses
unknown fields, so a typo can never publish silently.

`parsePortfolioContent(value)` returns `{ success: true, data }` or
`{ success: false, issues }`, where each issue has a dotted `path` (such as
`home.stats.0.label`) and a readable `message`. Besides field types and lengths,
it checks that:

- links are site paths, `https://` or `mailto:` addresses, and site links lead
  to a page the site builds;
- images are the site's own files under `/imgs/`;
- icons are ones the site can show;
- slugs are unique and match their page addresses;
- diagram lines join real boxes;
- every static page has SEO.

Raise `PORTFOLIO_CONTENT_VERSION` for any change an older site build could not read.

## Environment variables

None.
