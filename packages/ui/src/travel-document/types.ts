// The client projection produced by the API (projectProposal and
// buildPackProjection). Staff previews receive the same shape.
export type TravelPhoto = { ref: string; alt: string; caption?: string };
type Place = { location: string; dateTime: string; code?: string; terminal?: string; timeZone?: string };
type Shared = { clientNotes?: string; photos?: TravelPhoto[] };
export type TravelFlight = Shared & {
  carrier: string; carrierCode?: string; flightNumber?: string; departure: Place; arrival: Place; cabin?: string;
  direction?: "outbound" | "return" | "connection" | "internal"; stops?: string; seat?: string; seats?: string[]; cabinBaggage?: string; holdBaggage?: string;
  checkIn?: string; policies?: string[]; bookingReference?: string;
};
export type TravelEntry = Shared & { heading: string; text?: string; time?: string; pickup?: string; estimatedCost?: string; cuisine?: string; priceLevel?: number };
export type TravelStay = Shared & {
  name: string; location: string; checkIn: string; checkOut: string; room?: string; checkInTime?: string; checkOutTime?: string;
  inclusions?: string[]; phone?: string; email?: string; directionsUrl?: string; arrivalTransfer?: string; bookingReference?: string;
};
export type TravelDay = Shared & { day: number; date?: string; title: string; summary?: string; city?: string; experiences: TravelEntry[] };
export type TravelFact = { label: string; value: string };
export type TravelSpendingItem = { category: string; estimatedMinor: number; actualMinor?: number; notes?: string };
export type TravelOption = { id: string; name: string; description?: string; recommended?: boolean; totalMinor: number; lines: { label: string; amountMinor: number; quantity: number }[] };
export type TravelChecklistGroup = { title: string; items: { label: string; required?: boolean }[] };
type Section<T extends string, C> = { id: string; type: T; title: string; layout?: string; clientNotes?: string; summary?: string; content: C };
export type TravelSection =
  | Section<"overview", { summary: string; highlights?: string[] }>
  | Section<"itinerary", { days: TravelDay[] }>
  | Section<"flights", { items: TravelFlight[] }>
  | Section<"accommodation", { items: TravelStay[] }>
  | Section<"budget", { currency: string; basis: string; options: TravelOption[] }>
  | Section<"dining" | "transportation" | "recommendations", { items: TravelEntry[] }>
  | Section<"inclusions", { included: string[]; excluded: string[] }>
  | Section<"requirements" | "packing", { groups: TravelChecklistGroup[] }>
  | Section<"safety", { emergency: { id: string; label: string; value: string }[]; guidance: string[]; dos?: string[]; donts?: string[] }>
  | Section<"essentials", { items: TravelFact[] }>
  | Section<"spending", { currency: string; items: TravelSpendingItem[] }>;
export type TravelPackDetails = {
  welcome?: string; purpose?: string; practicalInfo?: string; insurance?: string;
  signOff?: string; signature?: string; plannerNote?: string; facts?: TravelFact[]; onArrival?: string[];
};
export type TravelDocumentData = {
  trip: { title: string; destination: string; startDate: string; endDate: string; currency: string; travellerCount?: number; destinations?: string[] };
  cover: { layout?: string; headline: string; subheading?: string; photo?: TravelPhoto };
  sections: TravelSection[];
  closing: { heading: string; message: string; photo?: TravelPhoto } | null;
  packDetails?: TravelPackDetails;
};
export type TravelDocumentFile = { id: string; label: string; description?: string | null; mimeType?: string; byteSize?: number };
