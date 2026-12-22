const key = (value) => String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

/** Two names are the same client only if they match apart from spacing and capitals. */
export const sameClientName = (left, right) => Boolean(key(left)) && key(left) === key(right);

/**
 * Groups records that have no client yet by the name written on them, for a
 * person to confirm. A shared email is only ever a hint: one address often
 * belongs to several businesses.
 */
export const suggestClientMatches = ({ records, clients }) => {
  const groups = new Map();
  for (const record of records) {
    const name = String(record.name || "").trim();
    if (!name) continue;
    const group = groups.get(key(name)) ?? { name, records: [] };
    group.records.push(record);
    groups.set(key(name), group);
  }
  return [...groups.values()].map((group) => {
    const emails = [...new Map(group.records.filter((record) => record.email).map((record) => [key(record.email), record.email.trim()])).values()];
    const match = clients.find((client) => sameClientName(client.name, group.name));
    return {
      name: group.name,
      emails,
      // More than one address may mean more than one client.
      needsReview: emails.length > 1,
      matchingClient: match ? { id: match.id, name: match.name } : null,
      sameEmailClients: clients
        .filter((client) => client !== match && client.email && emails.some((email) => key(email) === key(client.email)))
        .map(({ id, name }) => ({ id, name })),
      records: group.records,
    };
  }).sort((left, right) => right.records.length - left.records.length || left.name.localeCompare(right.name));
};
