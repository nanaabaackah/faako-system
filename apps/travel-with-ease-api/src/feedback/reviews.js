import { randomUUID } from "node:crypto";
import { z } from "zod";
import { appendAudit } from "../audit.js";
import { approvedTravellerReviews } from "../content/editorial-fields.js";
import { FeedbackError } from "./schema.js";

const MAX_REVIEWS = 30;
const entryKey = z.string().regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|i[0-9]{1,2})$/);
const optionalText = max => z.preprocess(value => typeof value === "string" && !value.trim() ? undefined : value, z.string().trim().min(1).max(max).optional());
export const staffReviewSchema = z.object({
  fullReview: z.string().trim().min(1).max(9000),
  rating: z.number().int().min(1).max(5).optional(),
  displayName: optionalText(80),
  destination: optionalText(160),
}).strict();
const featureSchema = z.object({ featured: z.boolean() }).strict();

// Older reviews have no id; until first saved they are addressed by position.
const keyOf = (review, index) => review.id || "i" + index;
const reviewText = review => review.fullReview || [review.preview, review.more].filter(Boolean).join("\n\n");
const view = (review, index) => ({
  key: keyOf(review, index), text: reviewText(review), rating: review.rating ?? null,
  displayName: review.displayName || null, destination: review.destination || null, featured: Boolean(review.featured),
  source: review.source === "feedback" ? "feedback" : "staff", feedbackId: review.feedbackId || null,
});

// Traveller reviews live in the Home page content and reach the website
// through the normal static build. Every change here saves Home and queues a
// reviews-only publication, so nothing else unpublished goes live with it.
export class WebsiteReviews {
  constructor({ pool, organisationId, environment, content, publication }) {
    Object.assign(this, { pool, organisationId, environment, content, publication });
  }

  async #live() {
    const live = await this.content.get("home", true);
    return live ? (live.body.reviews ?? approvedTravellerReviews.map(review => ({ ...review, source: "staff" }))) : null;
  }

  async #pendingJob() {
    const { rows } = await this.pool.query(`SELECT id,status FROM twe.publication_jobs WHERE organisation_id=$1 AND environment=$2
      AND status IN ('pending','building','deploying','verifying') LIMIT 1`, [this.organisationId, this.environment]);
    return rows[0] || null;
  }

  async list() {
    const reviews = await this.#live();
    const pending = await this.#pendingJob();
    return { homePublished: reviews !== null, publicationPending: Boolean(pending), limit: MAX_REVIEWS, reviews: (reviews || []).map(view) };
  }

  async #change(actor, requestId, mutate) {
    if (!this.publication) throw new FeedbackError(503, "service_unavailable", "Website publishing is not configured here.");
    if (await this.#pendingJob()) throw new FeedbackError(409, "publication_pending", "A website publication is in progress. Try again when it finishes.");
    const draft = await this.content.get("home");
    const live = await this.#live();
    if (!draft || live === null) throw new FeedbackError(409, "home_unpublished", "Publish the Home page once before publishing reviews.");
    const next = mutate(live.map(review => ({ ...review, id: review.id || randomUUID() })));
    if (next.length > MAX_REVIEWS) throw new FeedbackError(409, "reviews_full", `The website shows up to ${MAX_REVIEWS} reviews. Remove one first.`);
    const saved = await this.content.save("home", { ...draft.body, reviews: next }, draft.version, actor, requestId);
    try {
      const job = await this.publication.enqueue("home", saved.version, false, actor, requestId, null, { reviewsOnly: true });
      return { job, reviews: next };
    } catch (error) {
      // Put the Home draft back so a refused publication leaves nothing half-done.
      try { await this.content.save("home", draft.body, saved.version, actor, requestId); } catch { /* staff see the saved draft */ }
      throw error;
    }
  }

  async #feedbackEntry(requestId) {
    const { rows } = await this.pool.query(`SELECT pub.*,resp.id AS latest_response_id,resp.rating,resp.review,resp.publish_consent
      FROM twe.review_publications pub
      JOIN LATERAL (SELECT * FROM twe.feedback_responses x WHERE x.organisation_id=pub.organisation_id AND x.request_id=pub.request_id ORDER BY x.version DESC LIMIT 1) resp ON true
      WHERE pub.organisation_id=$1 AND pub.environment=$2 AND pub.request_id=$3`, [this.organisationId, this.environment, requestId]);
    if (!rows[0]) throw new FeedbackError(404, "not_found", "This traveller hasn’t agreed to share a review.");
    return rows[0];
  }

  async publishFeedback(requestId, actor, requestIdHeader) {
    const pub = await this.#feedbackEntry(requestId);
    if (!pub.publish_consent || !pub.review) throw new FeedbackError(409, "consent_withdrawn", "The traveller no longer agrees to share this review.");
    if (pub.status !== "awaiting_approval") throw new FeedbackError(409, "conflict", "This review isn’t awaiting approval.");
    const entry = { fullReview: pub.review, rating: pub.rating, displayName: pub.display_name, ...(pub.destination ? { destination: pub.destination } : {}), source: "feedback", feedbackId: requestId };
    const { job } = await this.#change(actor, requestIdHeader, reviews => {
      const index = reviews.findIndex(review => review.feedbackId === requestId);
      if (index < 0) return [{ id: randomUUID(), ...entry }, ...reviews];
      return reviews.map((review, position) => position === index ? { id: review.id, ...entry, ...(review.featured ? { featured: true } : {}) } : review);
    });
    await this.pool.query(`UPDATE twe.review_publications SET status=CASE WHEN response_id=$4 THEN 'published' ELSE status END,live=true,published_at=now(),
        published_response_id=$4,publication_job_id=$5,decided_by=$6,decided_at=now(),updated_at=now()
      WHERE organisation_id=$1 AND environment=$2 AND id=$3`, [this.organisationId, this.environment, pub.id, pub.latest_response_id, job.id, actor.id]);
    await appendAudit(this.pool, { organisationId: this.organisationId, actorId: actor.id, action: "review.published", recordId: requestId, requestId: requestIdHeader });
    return { job };
  }

  async unpublishFeedback(requestId, actor, requestIdHeader) {
    const pub = await this.#feedbackEntry(requestId);
    if (!pub.live) throw new FeedbackError(409, "conflict", "This review isn’t on the website.");
    const { job } = await this.#change(actor, requestIdHeader, reviews => reviews.filter(review => review.feedbackId !== requestId));
    await this.#markRemoved(requestId, job.id, actor.id);
    await appendAudit(this.pool, { organisationId: this.organisationId, actorId: actor.id, action: "review.unpublished", recordId: requestId, requestId: requestIdHeader });
    return { job };
  }

  async #markRemoved(requestId, jobId, actorId) {
    await this.pool.query(`UPDATE twe.review_publications SET live=false,status=CASE WHEN status='withdrawn' THEN status ELSE 'unpublished' END,
        publication_job_id=$4,decided_by=$5,decided_at=now(),updated_at=now()
      WHERE organisation_id=$1 AND environment=$2 AND request_id=$3`, [this.organisationId, this.environment, requestId, jobId, actorId]);
  }

  async decline(requestId, actor, requestIdHeader) {
    const pub = await this.#feedbackEntry(requestId);
    if (pub.status !== "awaiting_approval" || pub.live) throw new FeedbackError(409, "conflict", pub.live ? "Publish the update or remove the review from the website." : "This review isn’t awaiting approval.");
    await this.pool.query("UPDATE twe.review_publications SET status='declined',decided_by=$4,decided_at=now(),updated_at=now() WHERE organisation_id=$1 AND environment=$2 AND id=$3",
      [this.organisationId, this.environment, pub.id, actor.id]);
    await appendAudit(this.pool, { organisationId: this.organisationId, actorId: actor.id, action: "review.declined", recordId: requestId, requestId: requestIdHeader });
    return { declined: true };
  }

  async create(input, actor, requestIdHeader) {
    const { job } = await this.#change(actor, requestIdHeader, reviews => [...reviews, { id: randomUUID(), ...input, source: "staff" }]);
    return { job };
  }

  async #find(reviews, key) {
    const index = reviews.findIndex((review, position) => keyOf(review, position) === key);
    if (index < 0) throw new FeedbackError(404, "not_found", "Review not found. Reload and try again.");
    return index;
  }

  async update(key, input, actor, requestIdHeader) {
    const live = await this.#live();
    const index = await this.#find(live || [], key);
    // A traveller's own words are never edited by staff.
    if (live[index].source === "feedback") throw new FeedbackError(409, "review_locked", "Traveller reviews can’t be edited. Remove it instead.");
    const { job } = await this.#change(actor, requestIdHeader, reviews => reviews.map((review, position) => position === index
      ? { id: review.id, ...input, source: "staff", ...(review.featured ? { featured: true } : {}) } : review));
    return { job };
  }

  async remove(key, actor, requestIdHeader) {
    const live = await this.#live();
    const index = await this.#find(live || [], key);
    const feedbackId = live[index].feedbackId || null;
    const { job } = await this.#change(actor, requestIdHeader, reviews => reviews.filter((_, position) => position !== index));
    if (feedbackId) await this.#markRemoved(feedbackId, job.id, actor.id);
    await appendAudit(this.pool, { organisationId: this.organisationId, actorId: actor.id, action: "review.removed", recordId: feedbackId, requestId: requestIdHeader });
    return { job };
  }

  async feature(key, featured, actor, requestIdHeader) {
    const live = await this.#live();
    const index = await this.#find(live || [], key);
    const { job } = await this.#change(actor, requestIdHeader, reviews => reviews.map((review, position) => {
      if (position !== index) return review;
      const rest = { ...review };
      delete rest.featured;
      return featured ? { ...rest, featured: true } : rest;
    }));
    return { job };
  }

  mount(router, { auth, send, idParam }) {
    const publish = [auth.requireMutation, auth.requirePermission("content.publish")];
    router.get("/reviews", async (req, res) => send(req, res, await this.list()));
    router.post("/reviews", ...publish, async (req, res) => send(req, res, await this.create(staffReviewSchema.parse(req.body), req.staff, req.requestId), 202));
    router.post("/reviews/:key/update", ...publish, async (req, res) => send(req, res, await this.update(entryKey.parse(req.params.key), staffReviewSchema.parse(req.body), req.staff, req.requestId), 202));
    router.post("/reviews/:key/remove", ...publish, async (req, res) => send(req, res, await this.remove(entryKey.parse(req.params.key), req.staff, req.requestId), 202));
    router.post("/reviews/:key/feature", ...publish, async (req, res) => send(req, res, await this.feature(entryKey.parse(req.params.key), featureSchema.parse(req.body).featured, req.staff, req.requestId), 202));
    router.post("/:id/review/publish", ...publish, async (req, res) => send(req, res, await this.publishFeedback(idParam.parse(req.params.id), req.staff, req.requestId), 202));
    router.post("/:id/review/unpublish", ...publish, async (req, res) => send(req, res, await this.unpublishFeedback(idParam.parse(req.params.id), req.staff, req.requestId), 202));
    router.post("/:id/review/decline", ...publish, async (req, res) => send(req, res, await this.decline(idParam.parse(req.params.id), req.staff, req.requestId)));
  }
}
