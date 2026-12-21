# Dates and times

| What | How it is shown | Where the code is |
|---|---|---|
| Trip dates in the CMS and emails | Calendar dates, "12–19 Feb 2027" | `packages/validation/src/calendar-dates.js` |
| Staff timestamps (received, expires, sent) | Ghana time, "21 Dec 2026, 14:05 GMT" | `apps/travel-with-ease-portal/src/lib/staffDates.js` |
| Flight times | The airport's own clock, with its UTC offset when the time zone is set | `packages/ui/src/travel-document/format.ts` |

Flights saved before time zones were added show the entered time only: no "UTC"
and no duration, because the real offset is unknown. Links already sent show this
too. Adding both time zones brings the offset and duration back. Saved records do
not change.

"Dates to be confirmed" is for trips without dates. A missing received date is
left out.
