-- Additive: appointment rules follow the organisation's timezone, and client
-- reminders stay off until an admin switches them on.
-- Rollback: ALTER TABLE "BookingSettings" DROP COLUMN "timezone", DROP COLUMN "remindersEnabled";
ALTER TABLE "BookingSettings" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'Africa/Accra';
ALTER TABLE "BookingSettings" ADD COLUMN "remindersEnabled" BOOLEAN NOT NULL DEFAULT false;
