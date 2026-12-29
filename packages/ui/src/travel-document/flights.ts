import { travelDuration } from "./format.ts";
import type { TravelFlight } from "./types";

// The scheduled departure instant, or null while it is not confirmed. A clock
// time without the airport's zone is incomplete: the moment it passes is unknown.
export function flightDepartureInstant(flight: TravelFlight): number | null {
  const { dateTime, timeZone } = flight.departure;
  if (!timeZone || !/(Z|[+-]\d{2}:\d{2})$/.test(dateTime)) return null;
  const instant = Date.parse(dateTime);
  return Number.isFinite(instant) ? instant : null;
}

// The scheduled time has passed. This never means the flight left or was boarded.
export function departureTimePassed(flight: TravelFlight, now: number): boolean {
  const instant = flightDepartureInstant(flight);
  return instant !== null && now >= instant;
}

export function flightsByDeparture(flights: TravelFlight[]): TravelFlight[] {
  const at = (flight: TravelFlight) => { const value = Date.parse(flight.departure.dateTime); return Number.isFinite(value) ? value : Infinity; };
  return flights.map((flight, index) => ({ flight, index, at: at(flight) }))
    .sort((a, b) => (a.at === b.at ? a.index - b.index : a.at < b.at ? -1 : 1)).map(entry => entry.flight);
}

// A bare "Z" without a zone is a placeholder, so the two clocks cannot be compared.
const offsetKnown = ({ dateTime, timeZone }: TravelFlight["departure"]) => Boolean(timeZone) || /[+-]\d{2}:\d{2}$/.test(dateTime);
export function flightDuration(flight: TravelFlight): string {
  if (!offsetKnown(flight.departure) || !offsetKnown(flight.arrival)) return "";
  return travelDuration(flight.departure.dateTime, flight.arrival.dateTime);
}

export const flightDirectionLabels: Record<string, string> = { outbound: "Outbound flight", return: "Return flight", connection: "Connecting flight", internal: "Internal flight" };

// Every filled seat on a flight. A group flight lists one per traveller; an
// older flight has a single seat, shown as the only entry.
export function flightSeats(flight: { seat?: string; seats?: string[] }): string[] {
  const seats = (flight.seats || []).map(seat => seat.trim()).filter(Boolean);
  return seats.length ? seats : flight.seat?.trim() ? [flight.seat.trim()] : [];
}
// The seat fact as a label and value: "Seat" for one, "Seats" for several.
export function flightSeatFact(flight: { seat?: string; seats?: string[] }): [string, string | undefined] {
  const seats = flightSeats(flight);
  return [seats.length > 1 ? "Seats" : "Seat", seats.length ? seats.join(", ") : undefined];
}
