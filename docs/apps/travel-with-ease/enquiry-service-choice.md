# Service choice in the detailed enquiry form

The private form at `/plan-your-trip` opens with **Choose your service**. Each
service shows its name, price and description, and the service from the first
enquiry is already selected. Package enquiries skip the step because a package
has its own price.

## Where the text comes from

Names, prices and descriptions come from **Content → Services** in the CMS. The
website reads them when it is built, so a change appears after the website is
published. The form preview in the CMS uses the current Services draft, or names
without prices for staff who cannot read website content. If no service is
published, the form works without the step.

The step is not part of the editable questionnaire. Links already sent keep
their questionnaire version and show the step too.

## What the choice does

| Choice | Questions that follow |
| --- | --- |
| Travel Readiness Session | General advice |
| Full Trip Planning, Premium Concierge | Trip planning |
| Group Trip Planning | Group lead |
| Help me choose | The existing guiding question, then the matching route |

The API accepts a changed or cleared service only when the first enquiry was not
for a package, and only with an approved service ID and title. Everything else
fixed by the first enquiry must match. Links remain signed and single use, and a
repeated submission is still recognised.

The final choice is stored in `selectedServiceId` and `selectedServiceTitle`, so
staff lists and filters use it. When it differs from the first one, the original
is kept in `initialServiceId` and `initialServiceTitle`, and staff see it as
**First asked about**.

## Release order

Deploy the API before publishing the website. An older API rejects a changed
service as an unavailable link. An older website works with the newer API. There
is no database migration, and the change can be reverted without altering saved
enquiries.
