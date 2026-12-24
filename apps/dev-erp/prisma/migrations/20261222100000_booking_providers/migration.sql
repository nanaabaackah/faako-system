-- Additive: ERP users who can be booked, their weekly hours and time off.
-- Existing appointments keep a NULL provider and still block the whole organisation.
-- Rollback: ALTER TABLE "Booking" DROP COLUMN "providerId";
--           DROP TABLE "BookingProviderTimeOff", "BookingProviderHours", "BookingProvider";
CREATE TABLE "BookingProvider" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "userId" INTEGER NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BookingProvider_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BookingProvider_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BookingProvider_organizationId_userId_key" ON "BookingProvider"("organizationId", "userId");

CREATE TABLE "BookingProviderHours" (
  "id" SERIAL PRIMARY KEY,
  "providerId" INTEGER NOT NULL,
  "weekday" INTEGER NOT NULL,
  "startMinute" INTEGER NOT NULL,
  "endMinute" INTEGER NOT NULL,
  CONSTRAINT "BookingProviderHours_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "BookingProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BookingProviderHours_range_check" CHECK ("weekday" BETWEEN 0 AND 6 AND "startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute")
);
CREATE INDEX "BookingProviderHours_providerId_weekday_idx" ON "BookingProviderHours"("providerId", "weekday");

CREATE TABLE "BookingProviderTimeOff" (
  "id" SERIAL PRIMARY KEY,
  "providerId" INTEGER NOT NULL,
  "startAt" TIMESTAMP(3) NOT NULL,
  "endAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookingProviderTimeOff_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "BookingProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BookingProviderTimeOff_range_check" CHECK ("startAt" < "endAt")
);
CREATE INDEX "BookingProviderTimeOff_providerId_endAt_idx" ON "BookingProviderTimeOff"("providerId", "endAt");

ALTER TABLE "Booking" ADD COLUMN "providerId" INTEGER;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "BookingProvider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Booking_providerId_startAt_idx" ON "Booking"("providerId", "startAt");
