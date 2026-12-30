// Matches the API limit (MAX_FLIGHT_SEATS in travel-plans/schema.js).
export const MAX_FLIGHT_SEATS = 100;

// One seat box per traveller on a group flight. Boxes start at the number of
// travellers; an older flight's single seat becomes the first box.
export function seatBoxes(item, minimum) {
  const single = item.seat?.trim();
  const saved = item.seats?.length ? item.seats : single ? [single] : [];
  return saved.length >= minimum ? saved : [...saved, ...Array(minimum - saved.length).fill("")];
}

// Participant names label the boxes when known; otherwise "Traveller 2 seat".
export function seatLabel(travellers, position) {
  const name = travellers[position];
  return name ? `${name} seat` : `Traveller ${position + 1} seat`;
}
