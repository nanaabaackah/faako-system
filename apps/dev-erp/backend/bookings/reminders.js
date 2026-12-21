// Client reminders, 24 hours and 1 hour before an appointment.
//
// - off until an organisation switches them on;
// - each reminder is claimed in the database before sending, so two servers
//   cannot both send it, and a retry reuses the same email idempotency key;
// - a reminder that misses its window is skipped, never sent late.
import emailKit from "../../../../packages/email-kit/src/index.cjs";
import { formatBookingTime, resolveBookingTimezone } from "./bookingTime.js";
import { MEETING_PROVIDERS, validateMeetingLink } from "./meetingLinks.js";

const { EMAIL_THEMES, renderEmailLayout, renderKeyValueTable, renderPanel, renderParagraphs } = emailKit;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const STALE_CLAIM_MS = 10 * MINUTE;
const MAX_ATTEMPTS = 5;
export const REMINDER_INTERVAL_MS = 5 * MINUTE;
export const REMINDER_KINDS = Object.freeze({
  DAY_BEFORE: { opens: 24 * HOUR, closes: 20 * HOUR },
  HOUR_BEFORE: { opens: HOUR, closes: 10 * MINUTE },
});

export const buildReminderEmail = ({ booking, brandName, timezone }) => {
  const theme = EMAIL_THEMES.devErp;
  const link = validateMeetingLink(booking.meetingPlatform, booking.meetingLink);
  const rows = [
    ["Appointment", booking.title],
    ["Starts", formatBookingTime(booking.startAt, timezone)],
    ["With", booking.provider?.user?.fullName],
    ["Location", booking.location],
    ["Meeting platform", MEETING_PROVIDERS[booking.meetingPlatform]],
    ["Join link", link.ok ? link.url : null],
  ].filter(([, value]) => value);
  const intro = [`Hello ${booking.attendeeName || "there"},`, `This is a reminder of your appointment with ${brandName}.`];
  return {
    subject: `Reminder: ${booking.title}`.replace(/[\r\n]+/g, " "),
    text: [...intro, "", ...rows.map(([label, value]) => `${label}: ${value}`), "", "Thank you,", brandName].join("\n"),
    html: renderEmailLayout({
      theme, brandName, brandTagline: "Appointment reminder", eyebrow: "Reminder",
      title: "Your appointment is coming up", preheader: formatBookingTime(booking.startAt, timezone),
      introHtml: renderParagraphs(intro, { theme }),
      bodyHtml: renderPanel({ theme, title: "Appointment details", bodyHtml: renderKeyValueTable(rows, { theme }) }),
      footerHtml: renderParagraphs(["Thank you,", brandName], { theme }),
    }),
  };
};

const claim = async (prisma, { bookingId, kind, startAt, now }) => {
  const key = { bookingId, kind, startAt };
  try {
    return await prisma.bookingReminder.create({ data: { ...key, claimedAt: now } });
  } catch (error) {
    if (error?.code !== "P2002") throw error;
  }
  const row = await prisma.bookingReminder.findFirst({ where: key });
  const retryable = row && row.attempts < MAX_ATTEMPTS
    && (row.status === "FAILED" || (row.status === "SENDING" && now - row.claimedAt > STALE_CLAIM_MS));
  if (!retryable) return null;
  // Matching the attempt count means only one worker wins the retry.
  const { count } = await prisma.bookingReminder.updateMany({
    where: { id: row.id, status: row.status, attempts: row.attempts },
    data: { status: "SENDING", claimedAt: now, attempts: row.attempts + 1 },
  });
  return count === 1 ? { ...row, attempts: row.attempts + 1 } : null;
};

const eligible = (kind, now) => ({
  status: "CONFIRMED",
  source: "MANUAL",
  attendeeEmail: { not: null },
  startAt: { gt: new Date(now.getTime() + REMINDER_KINDS[kind].closes), lte: new Date(now.getTime() + REMINDER_KINDS[kind].opens) },
  organization: { bookingSettings: { remindersEnabled: true } },
});

export const sendDueReminders = async ({ prisma, sendEmail, logger, now = new Date() }) => {
  const summary = { sent: 0, failed: 0 };
  for (const kind of Object.keys(REMINDER_KINDS)) {
    const due = await prisma.booking.findMany({ where: eligible(kind, now), select: { id: true, startAt: true, createdAt: true }, orderBy: { startAt: "asc" } });
    for (const { id: bookingId, startAt, createdAt } of due) {
      // The client has only just booked; the later reminder is enough.
      if (kind === "DAY_BEFORE" && createdAt.getTime() > startAt.getTime() - REMINDER_KINDS[kind].opens) continue;
      try {
        const reminder = await claim(prisma, { bookingId, kind, startAt, now });
        if (!reminder) continue;
        // Reread after claiming: it may have been cancelled or moved meanwhile.
        const booking = await prisma.booking.findFirst({
          where: { ...eligible(kind, now), id: bookingId, startAt },
          include: { provider: { select: { user: { select: { fullName: true } } } }, organization: { select: { name: true, bookingSettings: { select: { timezone: true } } } } },
        });
        if (!booking) {
          // Release the claim, in case it is confirmed again at the same time.
          await prisma.bookingReminder.deleteMany({ where: { id: reminder.id, attempts: reminder.attempts } });
          continue;
        }
        const brandName = booking.organization.name;
        let status = "SENT";
        try {
          await sendEmail({
            ...buildReminderEmail({ booking, brandName, timezone: resolveBookingTimezone(booking.organization.bookingSettings?.timezone) }),
            organizationId: booking.organizationId,
            fromName: brandName,
            recipients: [booking.attendeeEmail],
            idempotencyKey: `dev-erp-booking-reminder/${bookingId}/${kind}/${startAt.getTime()}`,
          });
          summary.sent += 1;
        } catch (error) {
          status = "FAILED";
          summary.failed += 1;
          logger?.warn({ eventName: "bookings.reminder.failed", bookingId, kind, attempts: reminder.attempts, errorCode: error?.code || "EMAIL_SEND_FAILED" }, "Appointment reminder could not be sent");
        }
        await prisma.bookingReminder.updateMany({
          where: { id: reminder.id, attempts: reminder.attempts },
          data: { status, ...(status === "SENT" ? { sentAt: new Date() } : {}) },
        });
      } catch (error) {
        summary.failed += 1;
        logger?.warn({ eventName: "bookings.reminder.error", bookingId, kind, errorCode: error?.code || "REMINDER_ERROR" }, "Appointment reminder failed");
      }
    }
  }
  return summary;
};

export const startReminderScheduler = ({ prisma, sendEmail, logger, intervalMs = REMINDER_INTERVAL_MS }) => {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const summary = await sendDueReminders({ prisma, sendEmail, logger });
      if (summary.sent || summary.failed) logger?.info({ eventName: "bookings.reminders.run", ...summary }, "Appointment reminders processed");
    } catch (error) {
      logger?.warn({ eventName: "bookings.reminders.error", errorCode: error?.code || "REMINDER_ERROR" }, "Appointment reminder run failed");
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref?.();
  void tick();
  return timer;
};
