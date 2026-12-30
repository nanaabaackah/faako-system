# Form field sizes

The TWE website and CMS share one set of sizes in
`apps/travel-with-ease-web/src/styles/components/form-sizes.css`.

| Field | Height |
|---|---|
| Text, number, select, search, date, time | 48px |
| Short text area (limit up to 500 characters) | 96px |
| Standard text area | 128px |
| Long or rich text area (limit of 4,000 or more, or formatted text) | 192px |

Text areas grow with their content to 320px, then scroll. Browsers without
`field-sizing` keep the starting height and the resize handle.

Corners are 6px and side padding is 16px. Labels stay 14px in the CMS and 16px on
the website. Change a size here, not in a single form. Other Faako apps are not
affected.
