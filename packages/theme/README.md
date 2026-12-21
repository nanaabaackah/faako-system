# @faako/theme

Shared CSS theme foundations for Faako apps.

## What changed

Added ERP shell CSS patterns for topbar wrappers, page content/header wrappers, module group rendering, mobile bottom-nav frames, shell placeholder slots, and shared status badges.

## Where it lives

- `src/erp-shell.css`: ERP shell and navigation CSS.
- `src/system.css`: broader UI system tokens.

The shared spacing scale is available as `--sys-space-0`, `--sys-space-1`,
`--sys-space-2`, `--sys-space-3`, `--sys-space-4`, `--sys-space-6`,
`--sys-space-8`, `--sys-space-10`, `--sys-space-12`, `--sys-space-16`,
`--sys-space-20` and `--sys-space-24`. These map to zero and the approved
4–96px scale. Prefer 8-point increments for standard layout and use 4/12px for
compact or optical relationships.

## How to use it

The CSS is imported by `@faako/ui`, so apps that consume shared ERP shell components get these classes automatically.

## Environment variables

None.

## Setup or migration steps

None.

## Security or data impact

Structural UI standardization only. No auth, route, permission, database, or data access behavior changed.

## Known limitations

The shell placeholder styles are ready for offline, sync, notifications, and organization-switcher UI, but no backend data source is connected yet.

## Testing notes

Run affected ERP app builds and visually check sidebar, topbar, page body, status badges, and mobile bottom navigation spacing.
