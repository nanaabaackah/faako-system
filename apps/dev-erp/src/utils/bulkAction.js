/**
 * Run an action on every item and report each outcome, so one failure neither
 * hides the items that succeeded nor stops the rest.
 */
export const runBulkAction = async (items, action) => {
  const results = await Promise.allSettled(items.map((item) => action(item)));
  return {
    succeeded: items.filter((_, index) => results[index].status === "fulfilled"),
    failed: items.flatMap((item, index) => (results[index].status === "rejected" ? [{ item, message: results[index].reason?.message || "Unknown error." }] : [])),
  };
};

/** "2 of 5 were not archived. INV-1: reason; INV-2: reason" */
export const describeBulkFailures = ({ succeeded, failed }, verb, label) => {
  if (!failed.length) return "";
  const shown = failed.slice(0, 3).map(({ item, message }) => `${label(item)}: ${message.replace(/\.$/, "")}`).join("; ");
  const more = failed.length > 3 ? `; and ${failed.length - 3} more` : "";
  return `${failed.length} of ${succeeded.length + failed.length} ${failed.length === 1 ? "was" : "were"} not ${verb}. ${shown}${more}.`;
};
