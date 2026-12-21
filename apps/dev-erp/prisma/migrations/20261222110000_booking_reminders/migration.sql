-- Additive: one row per appointment, reminder type and start time, so no
-- reminder is sent twice and a rescheduled appointment gets new ones.
-- Rollback: DROP TABLE "BookingReminder";
CREATE TABLE "BookingReminder" (
  "id" SERIAL PRIMARY KEY,
  "bookingId" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "startAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SENDING',
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "claimedAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookingReminder_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BookingReminder_bookingId_kind_startAt_key" ON "BookingReminder"("bookingId", "kind", "startAt");
