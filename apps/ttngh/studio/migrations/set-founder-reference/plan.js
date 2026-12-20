/**
 * Chooses the existing founder profile for `siteSettings.founder`.
 * Never creates a profile: it fails unless exactly one published team member
 * still carries the legacy `isFounder` flag.
 */
export function founderReferenceFrom(founderIds) {
  if (founderIds.length !== 1) throw new Error(`Expected exactly one published team profile with the legacy founder flag, found ${founderIds.length}. Choose the founder in Site settings by hand.`);
  return { _type: "reference", _ref: founderIds[0] };
}
