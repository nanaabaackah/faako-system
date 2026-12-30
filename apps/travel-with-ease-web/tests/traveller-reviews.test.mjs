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
  assert.match(reviews, /track\.scrollBy/);
  assert.match(reviews, /aria-current/);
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

test("reviews are one scroll-snap row at every width with previous and next buttons", () => {
  const track = /\.traveller-reviews__track \{([\s\S]*?)\}/.exec(styles)[1];
  assert.match(track, /display: flex;/);
  assert.match(track, /overflow-x: auto;/);
  assert.match(track, /scroll-snap-type: x mandatory;/);
  assert.doesNotMatch(styles, /display: grid|grid-template-columns/);
  // About three cards above 900px with a peek of the next; tablet and phone sizes are unchanged.
  assert.match(styles, /\.traveller-reviews__card \{\s*flex: 1 0 30%;/);
  assert.match(styles, /flex: 0 0 min\(76vw, 440px\);/);
  assert.match(styles, /@media \(max-width: 600px\) \{\s*\.traveller-reviews__card \{\s*flex-basis: 100%;/);
  assert.match(styles, /min-height: 390px/);
  // Buttons: Iconsax from @faako/ui, labelled, 44px, start disabled, hidden unless the row scrolls.
  assert.match(reviews, /import \{ IconsaxIcon \} from "@faako\/ui"/);
  assert.match(reviews, /aria-label="Previous reviews"[^>]*disabled/);
  assert.match(reviews, /aria-label="Next reviews"/);
  assert.match(reviews, /name="ArrowLeft4"[^>]*aria-hidden="true"/);
  assert.match(reviews, /name="ArrowRight4"[^>]*aria-hidden="true"/);
  assert.match(styles, /\.traveller-reviews__step \{[\s\S]*?width: 44px;[\s\S]*?height: 44px;/);
  assert.match(styles, /\.traveller-reviews\[data-review-overflow="false"\] \[data-review-controls\] \{ display: none; \}/);
  assert.match(reviews, /data-review-count=\{reviews\.length\}/);
  // Keyboard, focus and motion.
  assert.match(reviews, /\["ArrowLeft", "ArrowRight"\]/);
  assert.match(reviews, /addEventListener\("focusin"/);
  assert.match(reviews, /prefers-reduced-motion: reduce/);
  assert.match(reviews, /\{ passive: true \}/);
  assert.doesNotMatch(reviews, /setInterval|autoplay/i);
  // No new icon library, no structured review data, text stays server-rendered.
  assert.equal((reviews.match(/from "@hugeicons\//g) || []).length, 2);
  assert.doesNotMatch(reviews, /application\/ld\+json|aggregateRating|schema\.org|itemprop/i);
  assert.match(reviews, /<RichText value=\{reviewValue\(review\)\}\/>/);
});
