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

## Travel dates in enquiries

Visitors pick a departure and return date. If they tick **My dates are
flexible**, both dates become optional (either one alone is fine) and they can
say how flexible they are (from ±1 day up to ±2 weeks). The answer is stored as
plain text, so older readers still show it:

| Answer | Stored as | Shown as |
|---|---|---|
| Fixed dates | `2027-02-12 to 2027-02-19` | 12–19 Feb 2027 |
| Flexible, no dates (and older answers) | `Flexible dates` | Flexible dates |
| Flexible with dates | `Flexible dates: 2027-02-12 to 2027-02-19, ±3 days` | 12–19 Feb 2027 (flexible, ±3 days) |
| Flexible, one date | `Flexible dates: from 2027-02-12` or `until …` | from 12 Feb 2027 (flexible) |

`parseTravelDates`, `formatTravelDates` and `describeTravelDates` in
`apps/travel-with-ease-api/src/enquiries/questionnaires/index.js` are the only
place this format is read or written. The flexibility labels are part of stored
answers: add new options, never reword existing ones. Client emails leave out
flexible answers with no dates. A new plan copies the dates only when the answer
has both.
