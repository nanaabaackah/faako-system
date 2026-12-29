// SVG outlines for the TearTicket body and stub. Pure geometry with no DOM or
// React, so it can be tested directly.
const fmt = (n: number) => n.toFixed(2);

export function buildTicketGeometry(W: number, H: number, S: number, R: number, holes: number, hole: number, notch: number, rough: number, vertical: boolean) {
  const main = vertical ? H : W, cross = vertical ? W : H, x = main - S, hr = hole / 2;
  const n = Math.max(1, Math.round(holes)), span = cross - 2 * notch;
  const bridge = Math.max(2, (span - n * hole) / (n + 1));
  let seed = n * 7919 + Math.round(cross);
  const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pt = (u: number, v: number) => vertical ? fmt(v) + "," + fmt(u) : fmt(u) + "," + fmt(v);
  const arc = (r: number, sweep: number, u: number, v: number) => "A" + fmt(r) + "," + fmt(r) + " 0 0 " + (vertical ? 1 - sweep : sweep) + " " + pt(u, v);
  const bridges = Array.from({ length: n + 1 }, (_, i) => {
    const y0 = notch + i * (bridge + hole), y1 = y0 + bridge, steps = Math.max(2, Math.round(bridge / 2.2));
    const pts = Array.from({ length: steps - 1 }, (_, k) => [x + (random() - .5) * 2 * rough, y0 + bridge * (k + 1) / steps] as [number, number]);
    return { y0, y1, pts };
  });
  let body = "M" + pt(R, 0) + "L" + pt(x - notch, 0) + arc(notch, 0, x, notch);
  bridges.forEach((b, i) => {
    b.pts.forEach(p => { body += "L" + pt(...p); });
    body += "L" + pt(x, b.y1);
    if (i < n) body += arc(hr, 0, x, b.y1 + hole);
  });
  body += arc(notch, 0, x - notch, cross) + "L" + pt(R, cross) + arc(R, 1, 0, cross - R) + "L" + pt(0, R) + arc(R, 1, R, 0) + "Z";
  let stub = "M" + pt(x + notch, 0) + "L" + pt(main - R, 0) + arc(R, 1, main, R) + "L" + pt(main, cross - R) + arc(R, 1, main - R, cross) + "L" + pt(x + notch, cross) + arc(notch, 0, x, cross - notch);
  for (let i = n; i >= 0; i--) {
    const b = bridges[i];
    for (let k = b.pts.length - 1; k >= 0; k--) stub += "L" + pt(...b.pts[k]);
    stub += "L" + pt(x, b.y0);
    if (i > 0) stub += arc(hr, 0, x, b.y0 - hole);
  }
  stub += arc(notch, 0, x + notch, 0) + "Z";
  // Open outlines that leave out the perforation, so a ticket can keep its
  // outer edge while the tear line stays see-through like a real perforation.
  const top = bridges[0].y0, bottom = bridges[n].y1;
  const bodyEdge = "M" + pt(x, bottom) + arc(notch, 0, x - notch, cross) + "L" + pt(R, cross) + arc(R, 1, 0, cross - R) + "L" + pt(0, R) + arc(R, 1, R, 0) + "L" + pt(x - notch, 0) + arc(notch, 0, x, top);
  const stubEdge = "M" + pt(x, top) + arc(notch, 0, x + notch, 0) + "L" + pt(main - R, 0) + arc(R, 1, main, R) + "L" + pt(main, cross - R) + arc(R, 1, main - R, cross) + "L" + pt(x + notch, cross) + arc(notch, 0, x, bottom);
  return { body, stub, bodyEdge, stubEdge };
}
