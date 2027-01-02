# Setting up portfolio publishing

Publishing lets Dev ERP update nanaabaackah.com: **Preview** builds the draft at a separate
address, and **Publish to the live site** replaces what visitors see. It stays off until the
steps below are done. Until then, edits stay in Dev ERP and the site keeps its current content.

You need: the Cloudflare account that hosts the `portfolio` Pages project, and the Railway
project that runs the Dev ERP API.

## Before you start

The Dev ERP release with the portfolio editor, and the portfolio site release that publishes
`/portfolio-content.json`, must both be live. The Dev ERP release runs its database migrations
on start-up.

## 1. The preview branch

Cloudflare builds previews from a branch. Create `portfolio-preview` from `main` (ask Claude,
or in GitHub: Branches → New branch → name `portfolio-preview`, source `main`).

Preview builds use that branch's code with the preview content. When the site's code changes,
update the branch from `main` so previews match the live site.

## 2. Two Cloudflare deploy hooks

In Cloudflare: **Workers & Pages → portfolio → Settings → Builds & deployments → Deploy hooks
→ Add deploy hook**.

1. Name `Dev ERP live`, branch `main`. Copy the address it shows.
2. Name `Dev ERP preview`, branch `portfolio-preview`. Copy that address too.

Under **Branch control**, make sure preview deployments include `portfolio-preview`.

Each address starts with `https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/`.
Treat them as secrets: anyone with one can start a build.

## 3. A build secret

Make a long random secret, for example in Terminal: `openssl rand -hex 32`. You'll paste the
same value into Railway and Cloudflare. It lets the portfolio build, and nothing else, download
what you publish.

## 4. Dev ERP settings on Railway

In Railway, open the Dev ERP API service → **Variables**, add these, then deploy:

| Variable | Value |
| --- | --- |
| `PORTFOLIO_DEPLOY_HOOK_LIVE` | The `Dev ERP live` hook address |
| `PORTFOLIO_DEPLOY_HOOK_PREVIEW` | The `Dev ERP preview` hook address |
| `PORTFOLIO_BUILD_TOKEN` | The build secret |
| `PORTFOLIO_PREVIEW_URL` | Optional: the preview address, usually `https://portfolio-preview.<project>.pages.dev` |

Only the organisation set as `DEFAULT_ORG_SLUG` (normally `bynana-portfolio`) can publish.
`PORTFOLIO_ORGANIZATION_SLUG` changes that if it ever needs to.

## 5. Portfolio build settings on Cloudflare

In Cloudflare: **portfolio → Settings → Environment variables**. Add both variables to
**Production** and to **Preview**, and mark the token as encrypted:

| Variable | Value |
| --- | --- |
| `PORTFOLIO_SNAPSHOT_URL` | `https://api.dev.nanaabaackah.com` |
| `PORTFOLIO_BUILD_TOKEN` | The same build secret |

## 6. First publish

1. In Dev ERP, open **Portfolio → Overview** and import the site content, if it isn't already.
2. Press **Preview**, wait a few minutes, and open the preview address. It should look exactly
   like the live site.
3. Make one small edit, press **Preview** again, and check the change appears.
4. Press **Publish to the live site**.

## Images

Image fields can use the site's own images or images you upload, from **Media & Documents**
or from **Upload an image** in any image picker. JPEG, PNG and WebP are accepted, up to 15 MB
each and 200 MB in total. iPhone photos in HEIC format need saving as JPEG first (Safari
usually does this when uploading).

Each upload is saved as WebP, at most 2400 px wide or tall, with location, camera and other
photo details removed. It reaches the site when you preview or publish. An image the draft
or any publication uses can't be deleted, so putting an earlier publication back always has
its images.

## If something goes wrong

- **A build fails:** Cloudflare keeps serving the last good version. The build log says why;
  for example, an unreachable Dev ERP or content that doesn't pass the checks.
- **Something published looks wrong:** on **Overview → Publishing**, press **Put this on the
  live site** on an earlier publication. It goes back exactly as it was, including its PDF.
- **Turn publishing off completely:** remove `PORTFOLIO_BUILD_TOKEN` from the Cloudflare
  environment variables and redeploy. The site then builds the content stored in its code.
