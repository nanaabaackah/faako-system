// Test-only synthetic questionnaire sends for the local demo. Nothing is emailed.
import {
  INVITATION_COOLDOWN_MINUTES, INVITATIONS_PER_DAY, INVITATIONS_PER_ENQUIRY_PER_DAY, continuableEnquiry,
} from "../../../travel-with-ease-api/src/enquiries/questionnaire-invitations.js";
import { QUESTIONNAIRE_VERSION } from "../../../travel-with-ease-api/src/enquiries/questionnaires/index.js";

const DAY = 86_400_000;
const pattern = /^\/api\/agent\/inquiries\/([^/]+)\/questionnaire-invitations$/;

export function createQuestionnaireInvitationFixture({ session, fail, copy, enquiries, clock = Date.now }) {
  const sends = [];
  const enquiryFor = id => enquiries.find(item => item.id === id && !item.anonymisedAt) || fail(404, "Enquiry not found.");
  // The same order of reasons as the API.
  const blocker = item => {
    const now = clock();
    const recent = sends.filter(send => now - Date.parse(send.sentAt) < DAY);
    const mine = recent.filter(send => send.enquiryId === item.id);
    if (item.archived) return [409, "Restore this enquiry before sending the questionnaire."];
    if (!continuableEnquiry(item.details)) return [409, "This enquiry can't receive the questionnaire."];
    if (item.details.questionnaireCompletedAt) return [409, "The questionnaire is already completed."];
    if (!item.contact?.email) return [409, "Add an email address to send the questionnaire."];
    if (mine.some(send => now - Date.parse(send.sentAt) < INVITATION_COOLDOWN_MINUTES * 60_000))
      return [429, `The questionnaire was sent in the last ${INVITATION_COOLDOWN_MINUTES} minutes. Wait before sending it again.`];
    if (mine.length >= INVITATIONS_PER_ENQUIRY_PER_DAY) return [429, `The questionnaire can be sent ${INVITATIONS_PER_ENQUIRY_PER_DAY} times a day for one enquiry. Try again tomorrow.`];
    if (recent.length >= INVITATIONS_PER_DAY) return [429, "Today's questionnaire sending limit has been reached. Try again tomorrow."];
    return null;
  };
  const list = item => {
    const mine = sends.filter(send => send.enquiryId === item.id).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
    const completedAt = item.details.questionnaireCompletedAt || null;
    const blocked = blocker(item);
    return copy({ completedAt, canSend: !blocked, unavailableReason: blocked?.[1] || null,
      items: mine.map(({ enquiryId: _enquiryId, ...send }, index) => ({ ...send,
        current: index === 0 && !completedAt && Date.parse(send.linkExpiresAt) > clock() })) });
  };
  return {
    get(url) {
      const match = url.pathname.match(pattern);
      if (!match) return undefined;
      return list(enquiryFor(match[1]));
    },
    post(path, json = {}) {
      const match = path.match(pattern);
      if (!match) return undefined;
      if (!session.user.permissions.includes("enquiries.write")) fail(403, "Your role can’t do this.");
      if (!/^[0-9a-f-]{36}$/i.test(json.idempotencyKey || "")) fail(400, "Check the questionnaire send request.");
      const replay = sends.find(send => send.id === json.idempotencyKey);
      if (replay) return copy(replay);
      const item = enquiryFor(match[1]);
      const blocked = blocker(item);
      if (blocked) fail(...blocked);
      const now = clock();
      const send = { id: json.idempotencyKey, enquiryId: item.id, sentAt: new Date(now).toISOString(), sentBy: session.user.displayName || "Demo Owner",
        questionnaireVersion: item.details.pinnedQuestionnaireVersion || QUESTIONNAIRE_VERSION, linkExpiresAt: new Date(now + 14 * DAY).toISOString(),
        deliveryStatus: "sent", emailStatus: "delivered" };
      sends.push(send);
      return copy(send);
    },
  };
}
