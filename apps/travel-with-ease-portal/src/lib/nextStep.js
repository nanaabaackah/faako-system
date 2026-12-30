import { travelPlanStatus } from "./travelPlanDraft.js";

// The one action staff should take next on a record, from its status alone.
// Wording only: it never grants access; each action still checks permissions.
export function travelPlanNextStep(plan = {}) {
  const isPack = plan.stage === "pack";
  if (plan.amendment_status === "draft") return "Finish the update";
  if (plan.amendment_status === "ready_for_review" || plan.status === "ready_for_review") return "Review and approve";
  if (plan.amendment_status === "approved") return isPack ? "Send the updated travel pack" : "Send the updated proposal";
  const status = travelPlanStatus(plan);
  if (status === "draft") return "Finish and send for review";
  if (status === "changes_requested") return "Read the requested changes";
  if (isPack) return status === "approved" ? "Send the travel pack" : null;
  if (status === "approved") return "Send to the client";
  if (status === "sent" || status === "viewed") return "Waiting for the client";
  if (status === "accepted") return plan.has_pack || plan.related_pack_id ? "Apply to the travel pack" : "Create the travel pack";
  return null;
}

export function enquiryNextStep(enquiry = {}) {
  if (enquiry.status === "new") return "Contact the client";
  if (enquiry.status === "contacted") return "Create a proposal";
  return null;
}
