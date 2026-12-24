const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

const chunk = (list, size) => {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) {
    chunks.push(list.slice(i, i + size));
  }
  return chunks;
};

export const fetchManagerTokens = async (client, { organizationId = null } = {}) => {
  const hasOrganizationId = Number.isInteger(Number(organizationId)) && Number(organizationId) > 0;
  const result = await client.query(
    `SELECT token
     FROM "managerDevice"
     WHERE token IS NOT NULL
       ${hasOrganizationId ? `AND "organizationId" = $1` : ""}`,
    hasOrganizationId ? [Number(organizationId)] : []
  );
  return result.rows.map((row) => row.token).filter(Boolean);
};

export const sendManagerPush = async (tokens, message) => {
  if (!tokens?.length) return;
  if (typeof fetch !== "function") return;

  const batches = chunk(tokens, 100);
  for (const batch of batches) {
    const payload = batch.map((token) => ({
      to: token,
      sound: "default",
      title: message.title,
      body: message.body,
      data: message.data || {},
    }));

    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      console.warn("Expo push failed:", response.status, errorText);
    }
  }
};

export const notifyManager = async (client, message, { organizationId = null } = {}) => {
  const tokens = await fetchManagerTokens(client, { organizationId });
  await sendManagerPush(tokens, message);
};
