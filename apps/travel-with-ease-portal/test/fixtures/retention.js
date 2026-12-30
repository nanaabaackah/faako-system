// Test-only synthetic data retention for the local demo. Counts are
// illustrative; nothing is ever anonymised here.
export function createRetentionFixture({ session, fail, copy, enquiries, plans }) {
  const need = permission => { if (!session.user.permissions.includes(permission)) fail(403, "Your role can’t do this."); };
  const holds = () => [
    ...enquiries.filter(item => item.hold).map(item => ({ type: "enquiry", id: item.id, label: item.contact?.name || "Enquiry", reason: item.hold.reason, heldAt: item.hold.heldAt })),
    ...[...plans.values()].filter(plan => plan.retention_hold_at).map(plan => ({ type: "travel_plan", id: plan.id, label: plan.reference + " · " + plan.title, reason: plan.retention_hold_reason, heldAt: plan.retention_hold_at })),
  ];
  return {
    get(url) {
      if (url.pathname.replace(/\/$/, "") !== "/api/agent/retention") return undefined;
      need("retention.manage");
      return copy({ enabled: false, environment: "staging",
        periods: { unsuccessfulEnquiryDays: 90, completedTripMonths: 12, stagingTestDataDays: 60, bookingAttachmentDays: 30, securityAuditMonths: 12, expiredSessionDays: 7 },
        due: { unsuccessfulEnquiries: 3, completedTrips: 1, standaloneFeedback: 0, stagingEnquiries: 2, stagingPlans: 1, stagingFeedback: 0, bookingAttachments: 0, securityAuditEvents: 14, expiredSessions: 6 },
        holds: holds(), anonymised: { enquiries: 0, plans: 0 }, attachmentsNeedStorage: false });
    },
    post(path, json = {}) {
      if (path !== "/api/agent/retention/holds") return undefined;
      need("retention.manage");
      if (json.hold && !String(json.reason || "").trim()) fail(400, "Give a reason for the hold.");
      const heldAt = json.hold ? new Date().toISOString() : null;
      if (json.type === "enquiry") {
        const item = enquiries.find(entry => entry.id === json.id) || fail(404, "Record not found.");
        item.hold = json.hold ? { reason: json.reason.trim(), heldAt } : null;
        return copy({ type: "enquiry", id: item.id, hold: item.hold });
      }
      const plan = [...plans.values()].find(entry => entry.id === json.id) || fail(404, "Record not found.");
      plan.retention_hold_reason = json.hold ? json.reason.trim() : null;
      plan.retention_hold_at = heldAt;
      return copy({ type: "travel_plan", id: plan.id, hold: json.hold ? { reason: plan.retention_hold_reason, heldAt } : null });
    },
  };
}
