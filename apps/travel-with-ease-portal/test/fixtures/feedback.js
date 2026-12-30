// Test-only synthetic feedback for the local demo. Never imported by
// application code or builds. Names and addresses are fictional.
import { approvedTravellerReviews } from "../../../travel-with-ease-api/src/content/editorial-fields.js";

const at = days => new Date(Date.UTC(2026, 11, 22) + days * 86_400_000).toISOString();
const id = n => "f0000000-0000-4000-8000-00000000000" + n;

export function createFeedbackFixture({ session, fail, copy, plans }) {
  const can = permission => session.user.permissions.includes(permission);
  const need = permission => { if (!can(permission)) fail(403, "Your role can’t do this."); };
  let settings = { enabled: true, activatedAt: at(-60), requestDelayHours: 48, reminderIntervalDays: 7, maxReminders: 1, linkValidityDays: 30, followUpThreshold: 3, recipientStaffIds: [], version: 1 };
  const staff = [{ id: "s0000000-0000-4000-8000-000000000001", role: "owner", name: "Demo Owner" }, { id: "s0000000-0000-4000-8000-000000000002", role: "editor", name: "Demo Editor" }];
  let reviews = approvedTravellerReviews.map(review => ({ ...review, source: "staff" }));
  const items = [
    { id: id(1), planId: "a1000000-0000-4000-8000-000000000002", planReference: "TP-A10000000002", source: "automatic", recipientName: "Ama Mensah", recipientEmail: "ama@example.invalid",
      tripLabel: "Istanbul and Cappadocia", destination: "Istanbul, Türkiye", tripEndDate: "2026-12-10", status: "submitted", dueAt: at(-10), sentAt: at(-10), expiresAt: at(20), remindersSent: 0,
      submittedAt: at(-8), cancelledAt: null, response: { id: id(1), version: 1, rating: 5, review: "Every detail was handled. The balloon morning in Cappadocia is something I’ll never forget.", privateNote: null,
        publishConsent: true, displayName: "initial", submittedAt: at(-8) }, publication: { status: "awaiting_approval", publishedAt: null, displayName: "Ama M.", live: false, job: null, outdated: false, needsRemoval: false }, followUp: null },
    { id: id(2), planId: null, planReference: null, source: "standalone", recipientName: "Kofi Boateng", recipientEmail: "kofi@example.invalid",
      tripLabel: "Weekend in Cape Coast", destination: "Cape Coast, Ghana", tripEndDate: "2026-12-05", status: "submitted", dueAt: at(-15), sentAt: at(-15), expiresAt: at(15), remindersSent: 1,
      submittedAt: at(-6), cancelledAt: null, response: { id: id(2), version: 1, rating: 2, review: "Lovely hotel, but the transfer was late both days.", privateNote: "Our driver didn’t answer his phone on Saturday morning.",
        publishConsent: false, displayName: "initial", submittedAt: at(-6) }, publication: null, followUp: "follow_up" },
    { id: id(3), planId: null, planReference: null, source: "standalone", recipientName: "Esi Owusu", recipientEmail: "esi@example.invalid",
      tripLabel: "Zanzibar honeymoon", destination: "Zanzibar, Tanzania", tripEndDate: "2026-12-18", status: "sent", dueAt: at(-2), sentAt: at(-2), expiresAt: at(28), remindersSent: 0,
      submittedAt: null, cancelledAt: null, response: null, publication: null, followUp: null },
  ];
  const details = new Map(items.map(item => [item.id, {
    versions: item.response ? [{ ...item.response, via: "link", privateNotePurgedAt: null }] : [],
    followUps: item.followUp ? [{ status: "follow_up", note: null, createdAt: item.submittedAt, actor: "System" }] : [],
    emails: [{ id: item.id + "-e", template: "feedback-request", subject: "How was your trip?", status: "delivered", createdAt: item.sentAt, updatedAt: item.sentAt }],
  }]));
  const find = key => items.find(item => item.id === key) || fail(404, "Feedback not found.");
  const detail = key => copy({ ...find(key), ...details.get(key) });
  const summary = () => {
    const answered = items.filter(item => item.response);
    return { averageRating: answered.length ? Math.round(answered.reduce((sum, item) => sum + item.response.rating, 0) / answered.length * 100) / 100 : null,
      received: answered.length, asked: items.filter(item => item.sentAt).length, answered: answered.length,
      responseRate: Math.round(answered.length / Math.max(1, items.filter(item => item.sentAt).length) * 1000) / 10,
      pending: items.filter(item => ["scheduled", "sent"].includes(item.status)).length,
      awaitingApproval: items.filter(item => item.publication?.status === "awaiting_approval").length,
      followUp: items.filter(item => item.followUp === "follow_up").length, distribution: [], trend: [], byDestination: [], byTrip: [] };
  };
  const views = {
    all: () => true, pending: item => ["scheduled", "sent"].includes(item.status), awaiting_approval: item => item.publication?.status === "awaiting_approval" || item.publication?.needsRemoval,
    published: item => item.publication?.live, private: item => item.response?.privateNote, follow_up: item => item.followUp === "follow_up",
  };
  const reviewList = () => ({ homePublished: true, publicationPending: false, limit: 30, reviews: reviews.map((review, index) => ({
    key: review.id || "i" + index, text: review.fullReview || [review.preview, review.more].filter(Boolean).join("\n\n"), rating: review.rating ?? null,
    displayName: review.displayName || null, destination: review.destination || null, featured: Boolean(review.featured), source: review.source === "feedback" ? "feedback" : "staff", feedbackId: review.feedbackId || null })) });
  const reviewIndex = key => { const index = reviews.findIndex((review, position) => (review.id || "i" + position) === key); return index < 0 ? fail(404, "Review not found.") : index; };

  return {
    get(url) {
      const path = url.pathname;
      if (!path.startsWith("/api/agent/feedback")) return undefined;
      need("feedback.read");
      if (path === "/api/agent/feedback") {
        const view = views[url.searchParams.get("view") || "all"] || views.all;
        const q = (url.searchParams.get("q") || "").toLowerCase(), rating = Number(url.searchParams.get("rating")) || null, status = url.searchParams.get("status");
        const list = items.filter(item => view(item) && (!q || [item.recipientName, item.recipientEmail, item.tripLabel].join(" ").toLowerCase().includes(q))
          && (!rating || item.response?.rating === rating) && (!status || item.status === status));
        return copy({ items: list, total: list.length });
      }
      if (path === "/api/agent/feedback/summary") return summary();
      if (path === "/api/agent/feedback/settings") return copy({ settings, staff });
      if (path === "/api/agent/feedback/reviews") return reviewList();
      const plan = path.match(/^\/api\/agent\/feedback\/plans\/([^/]+)$/);
      if (plan) {
        const record = [...plans.values()].find(item => item.id === plan[1]) || fail(404, "Travel plan not found.");
        return copy({ tripFinished: true, cancelled: Boolean(record.cancelled_at), requests: items.filter(item => item.planId === plan[1]),
          notRequested: [{ email: "selin@example.invalid", name: "Selin Demir" }] });
      }
      const one = path.match(/^\/api\/agent\/feedback\/([^/]+)$/);
      if (one) return detail(one[1]);
      return undefined;
    },
    post(path, json = {}) {
      if (!path.startsWith("/api/agent/feedback")) return undefined;
      need("feedback.read");
      if (path === "/api/agent/feedback/settings") {
        need("feedback.settings");
        if (json.expectedVersion !== settings.version) fail(409, "These settings changed. Reload before saving.");
        settings = { ...settings, ...json, activatedAt: json.enabled && !settings.enabled ? new Date().toISOString() : settings.activatedAt, version: settings.version + 1 };
        delete settings.expectedVersion;
        return copy(settings);
      }
      if (path === "/api/agent/feedback/standalone") {
        need("feedback.write");
        const item = { id: id(items.length + 1), planId: null, planReference: null, source: "standalone", recipientName: json.recipientName, recipientEmail: json.recipientEmail.toLowerCase(),
          tripLabel: json.tripLabel, destination: json.destination || null, tripEndDate: json.tripEndDate, status: "sent", dueAt: new Date().toISOString(), sentAt: new Date().toISOString(),
          expiresAt: at(30), remindersSent: 0, submittedAt: null, cancelledAt: null, response: null, publication: null, followUp: null };
        items.unshift(item);
        details.set(item.id, { versions: [], followUps: [], emails: [] });
        return copy(item);
      }
      if (path === "/api/agent/feedback/reviews") {
        need("content.publish");
        reviews = [...reviews, { id: crypto.randomUUID(), ...json, source: "staff" }];
        return { job: { id: crypto.randomUUID(), status: "pending" } };
      }
      const reviewAction = path.match(/^\/api\/agent\/feedback\/reviews\/([^/]+)\/(update|remove|feature)$/);
      if (reviewAction) {
        need("content.publish");
        const index = reviewIndex(reviewAction[1]);
        if (reviewAction[2] === "update") {
          if (reviews[index].source === "feedback") fail(409, "Traveller reviews can’t be edited. Remove it instead.");
          reviews[index] = { id: reviews[index].id || crypto.randomUUID(), ...json, source: "staff" };
        } else if (reviewAction[2] === "remove") {
          const removed = reviews[index];
          reviews = reviews.filter((_, position) => position !== index);
          const item = items.find(entry => entry.id === removed.feedbackId);
          if (item) item.publication = { ...item.publication, live: false, status: item.publication.status === "withdrawn" ? "withdrawn" : "unpublished", needsRemoval: false };
        } else reviews[index] = { ...reviews[index], featured: Boolean(json.featured) };
        return { job: { id: crypto.randomUUID(), status: "pending" } };
      }
      const plan = path.match(/^\/api\/agent\/feedback\/plans\/([^/]+)\/(send|cancelled)$/);
      if (plan) {
        const record = [...plans.values()].find(item => item.id === plan[1]) || fail(404, "Travel plan not found.");
        if (plan[2] === "cancelled") { need("plans.approve"); record.cancelled_at = json.cancelled ? new Date().toISOString() : null; return { cancelled: Boolean(json.cancelled) }; }
        need("feedback.write");
        const item = { id: id(items.length + 1), planId: record.id, planReference: record.reference, source: "manual", recipientName: "Selin Demir", recipientEmail: json.email,
          tripLabel: record.title, destination: record.destination, tripEndDate: record.end_date, status: "sent", dueAt: new Date().toISOString(), sentAt: new Date().toISOString(),
          expiresAt: at(30), remindersSent: 0, submittedAt: null, cancelledAt: null, response: null, publication: null, followUp: null };
        items.unshift(item);
        details.set(item.id, { versions: [], followUps: [], emails: [] });
        return copy(item);
      }
      const action = path.match(/^\/api\/agent\/feedback\/([^/]+)\/(actions|follow-ups|review\/publish|review\/unpublish|review\/decline)$/);
      if (!action) return undefined;
      const item = find(action[1]);
      if (action[2] === "actions") {
        need("feedback.write");
        if (json.action === "cancel") Object.assign(item, { status: "cancelled", cancelledAt: new Date().toISOString() });
        else Object.assign(item, { status: "sent", sentAt: new Date().toISOString(), expiresAt: at(30) });
        return detail(item.id);
      }
      if (action[2] === "follow-ups") {
        need("feedback.write");
        details.get(item.id).followUps.unshift({ status: json.status, note: json.note || null, createdAt: new Date().toISOString(), actor: session.user.displayName });
        if (json.status !== "note") item.followUp = json.status;
        return detail(item.id);
      }
      need("content.publish");
      if (action[2] === "review/publish") {
        const entry = { fullReview: item.response.review, rating: item.response.rating, displayName: item.publication.displayName, destination: item.destination, source: "feedback", feedbackId: item.id };
        const index = reviews.findIndex(review => review.feedbackId === item.id);
        reviews = index < 0 ? [{ id: crypto.randomUUID(), ...entry }, ...reviews] : reviews.map((review, position) => position === index ? { id: review.id, ...entry } : review);
        item.publication = { ...item.publication, status: "published", live: true, publishedAt: new Date().toISOString(), job: "live", outdated: false };
      } else if (action[2] === "review/unpublish") {
        reviews = reviews.filter(review => review.feedbackId !== item.id);
        item.publication = { ...item.publication, status: "unpublished", live: false, needsRemoval: false };
      } else item.publication = { ...item.publication, status: "declined" };
      return { job: { id: crypto.randomUUID(), status: "pending" } };
    },
  };
}
