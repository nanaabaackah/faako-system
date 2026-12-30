// A final travel pack remains accessible for the seven full calendar days
// after its approved end date. Proposal decision links use a separate policy.
export const TRAVEL_PACK_POST_TRIP_DAYS = 7;
export function travelPackExpiresAt(endDate) {
  if (typeof endDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new RangeError("A valid approved trip end date is required.");
  const end = new Date(endDate + "T00:00:00.000Z");
  if (!Number.isFinite(end.getTime()) || end.toISOString().slice(0,10) !== endDate) throw new RangeError("A valid approved trip end date is required.");
  end.setUTCDate(end.getUTCDate() + TRAVEL_PACK_POST_TRIP_DAYS + 1);
  return end.toISOString();
}
export function canIssueTravelPackLink(endDate, now=Date.now()) {
  return Number.isFinite(now) && Date.parse(travelPackExpiresAt(endDate)) > now;
}
