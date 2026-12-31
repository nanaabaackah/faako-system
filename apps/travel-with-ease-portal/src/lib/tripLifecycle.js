// Staff wording for the trip lifecycle the API derives (travel-plans/lifecycle.js).
// "planning" and "archived" show no trip chip: the plan status already says it.
export const tripLifecycleLabels = Object.freeze({
  upcoming: "Upcoming",
  in_progress: "Travelling",
  awaiting_closeout: "Awaiting closeout",
  completed: "Completed",
  cancelled: "Cancelled",
});

const tones = { upcoming: "info", in_progress: "info", awaiting_closeout: "warning", completed: "success", cancelled: "neutral" };

// Filters on the Trips tab. "overdue" narrows Awaiting closeout to trips past
// their automatic completion date.
export const tripFilters = Object.freeze([
  ["", "All trips"],
  ["upcoming", "Upcoming"],
  ["in_progress", "Travelling"],
  ["awaiting_closeout", "Awaiting closeout"],
  ["overdue", "Closeout overdue"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
]);

export const isTripFilter = value => tripFilters.some(([key]) => key === value);

// Query string for the Trips tab: every confirmed trip, or one lifecycle.
export function tripFilterQuery(filter) {
  if (filter === "overdue") return "trips=true&lifecycle=awaiting_closeout&overdue=true";
  return "trips=true" + (filter ? "&lifecycle=" + encodeURIComponent(filter) : "");
}

// { label, tone } for a list row or record, or null when no chip applies.
export function tripLifecycleChip(item) {
  const lifecycle = item?.lifecycle;
  if (!Object.hasOwn(tripLifecycleLabels, lifecycle)) return null;
  if (lifecycle === "awaiting_closeout" && (item.closeout_overdue || item.overdue)) return { label: "Closeout overdue", tone: "danger", lifecycle };
  return { label: tripLifecycleLabels[lifecycle], tone: tones[lifecycle], lifecycle };
}

// Checklist states: icon, accessible name and tone. Text always carries the
// meaning; colour and icon only repeat it.
export const closeoutStates = Object.freeze({
  ok: { icon: "TickCircle", name: "Done", tone: "success" },
  blocking: { icon: "Danger", name: "Blocks completion", tone: "danger" },
  warning: { icon: "InfoCircle", name: "Check before completing", tone: "warning" },
});

export const closeoutEventLabels = Object.freeze({
  trip_completed: "Trip completed",
  trip_reopened: "Trip reopened",
  trip_cancelled: "Trip cancelled",
  trip_restored: "Trip restored",
});

export const closeoutEventActor = event => event.method === "auto" ? "Automatically" : event.actorName || "Staff member";
