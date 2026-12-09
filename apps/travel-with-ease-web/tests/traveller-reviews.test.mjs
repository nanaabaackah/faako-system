import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = relative => readFileSync(new URL(relative, import.meta.url), "utf8");
const home = read("../src/components/PublishedHome.astro");
const reviews = read("../src/components/TravellerReviews.astro");
const styles = read("../src/styles/components/traveller-reviews.css");
const approved = JSON.parse(read("../content/approved-public-release.json")).pages.home;

test("homepage places traveller reviews after its CTA and before the shared enquiry/footer", () => {
  assert.match(home, /import TravellerReviews from "\.\/TravellerReviews\.astro"/);
  assert.match(home, /<ClosingCta enquiryAvailable=\{Boolean\(contact\)\} \/>[\s\S]*?<TravellerReviews \/>/);
  assert.match(read("../src/pages/index.astro"), /<PublishedHome content=\{content\} \/>/);
  assert.match(read("../src/components/CinematicEnquiry.astro"), /<PublicFooter cinematic \/>/);
});

test("review section keeps complete anonymous testimonials available in an accessible modal without fabricated ratings", () => {
  assert.equal(approved.reviews.length, 3);
  const text = JSON.stringify(approved.reviews);
  assert.match(reviews, /home\.reviews/);
  assert.match(reviews, /copy\.reviewsHeading/);
  assert.match(text, /I had an exceptional experience with TWE/);
  assert.match(text, /Overall, I really enjoyed my Rwanda trip/);
  assert.match(text, /The Kenya Airways cancellation and long Nairobi layover/);
  assert.match(text, /One thing I would suggest is having fewer generic activities/);
  assert.match(text, /When I got my visa, I honestly didn't know where to start/);
  assert.match(text, /I will definitely use Travel with Ease again/);
  assert.match(reviews, /review\.fullReview/);
  assert.match(reviews, /review\.more/);
  assert.match(reviews, /review\.rating/);
  assert.match(reviews, /aria-label=\{`\$\{review\.rating\} out of 5 stars`\}/);
  assert.match(reviews, /<RichText value=\{reviewValue\(review\)\}\/>/);
  assert.match(reviews, /Read more/);
  assert.match(reviews, /<dialog/);
  assert.match(reviews, /showModal\(\)/);
  assert.match(reviews, /dialog\.addEventListener\("close", \(\) => button\.focus\(\)\)/);
  assert.doesNotMatch(reviews, /reviewPreview/);
  assert.doesNotMatch(reviews, /copy\.reviewsExpand/);
  assert.ok(approved.reviews.every(review => review.rating === undefined));
  assert.doesNotMatch(reviews, /Client Love|CLIENT LOVE|Jennifer H|reviewerName|avatar|<img/);
  assert.doesNotMatch(reviews, /<a[^>]+href="\/reviews"/);
});

test("review navigation respects mobile scroll snapping and keeps the accessible dots functional", () => {
  assert.match(reviews, /aria-labelledby="traveller-reviews-heading"/);
  assert.match(reviews, /role="region"/);
  assert.match(reviews, /aria-label="Traveller reviews"/);
  assert.match(reviews, /tabindex="0"/);
  assert.ok(reviews.includes('aria-label={`Show review ${index + 1}`}'));
  assert.match(reviews, /track\.scrollTo/);
  assert.match(reviews, /aria-current/);
  assert.match(styles, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(styles, /align-items: stretch/);
  assert.match(styles, /-webkit-line-clamp: 6/);
  assert.match(styles, /traveller-reviews__dialog/);
  assert.doesNotMatch(styles, /traveller-reviews__toggle/);
  assert.match(styles, /scroll-snap-type: x mandatory/);
  assert.match(styles, /@media \(max-width: 600px\)/);
  assert.match(styles, /--brand-canvas/);
  assert.match(styles, /--brand-navy/);
  assert.match(styles, /--twe-radius-card/);
  assert.doesNotMatch(styles, /linear-gradient|\.eyebrow/);
});
