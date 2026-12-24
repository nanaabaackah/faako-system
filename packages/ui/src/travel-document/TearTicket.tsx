// Adapted from the React Bits TearTicket JavaScript + CSS source supplied for
// the Travel With Ease pack. SVG perforations, drag/keyboard tear and
// the automatic tear are visual only; no ticket state is sent to any API. The image
// and parallax layer of the original is omitted because packs never use it.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { motion, useMotionTemplate, useReducedMotion, useSpring } from "motion/react";

const spring = { stiffness: 220, damping: 24, mass: .6 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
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
  return { body, stub };
}

type TearTicketProps = {
  children?: ReactNode; stub?: ReactNode; orientation?: "horizontal" | "vertical";
  torn?: boolean; defaultTorn?: boolean; onTear?: () => void;
  width?: number; height?: number; stubSize?: number; radius?: number; holes?: number; holeSize?: number; notch?: number; roughness?: number;
  tearAngle?: number; stretch?: number; resistance?: number; rotate?: number; tilt?: boolean; tiltMax?: number; tiltReach?: number;
  perspective?: number; background?: string; color?: string; border?: boolean; borderColor?: string; borderWidth?: number;
  stubBackground?: string; recenter?: boolean; disabled?: boolean; ariaLabel?: string; className?: string;
};
type Drag = { id: number; x: number; y: number };

export function TearTicket({
  children = null, stub = null, orientation = "horizontal", torn, defaultTorn = false, onTear,
  width = 460, height = 250, stubSize = 150, radius = 16, holes = 12, holeSize = 6, notch = 3, roughness = 0,
  tearAngle = 30, stretch = 30, resistance = .45, rotate = 4, tilt = true, tiltMax = 9, tiltReach = 260,
  perspective = 1000, background = "#1c1c1e", color = "#f5f5f5", border = true, borderColor = "", borderWidth = 1,
  stubBackground = "", recenter = true, disabled = false, ariaLabel = "Tear off the stub", className = "",
}: TearTicketProps) {
  const reduce = useReducedMotion(), controlled = torn !== undefined;
  const [inner, setInner] = useState(defaultTorn), used = controlled ? torn : inner;
  const [fit, setFit] = useState(1), [pull, setPull] = useState(0), [grabbing, setGrabbing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [seen, setSeen] = useState(used), [byHand, setByHand] = useState(false);
  const root = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null), timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const vertical = orientation === "vertical";
  const id = useId().replaceAll(":", "");
  const geo = useMemo(() => buildTicketGeometry(width, height, stubSize, radius, holes, holeSize, notch, roughness, vertical), [width, height, stubSize, radius, holes, holeSize, notch, roughness, vertical]);
  const tx = useSpring(0, spring), ty = useSpring(0, spring);
  const angle = reduce ? 0 : rotate;
  const plane = useMotionTemplate`perspective(${perspective}px) rotate(${angle}deg) rotateX(${tx}deg) rotateY(${ty}deg)`;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setFit(Math.min(1, el.clientWidth / width) || 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect();
  }, [width]);
  useEffect(() => {
    if (!used) { setPull(0); setDropping(false); setByHand(false); }
  }, [used]);
  // Torn by the owner while on screen: play the same drop. A ticket that is
  // already torn when it first appears never animates.
  if (seen !== used) {
    setSeen(used);
    if (used && !byHand && !reduce) setDropping(true);
  }
  useEffect(() => {
    if (!used || !dropping) return undefined;
    const timer = setTimeout(() => { setDropping(false); setPull(0); }, 320);
    return () => clearTimeout(timer);
  }, [used, dropping]);
  useEffect(() => () => clearTimeout(timeout.current), []);
  const resetTilt = () => { tx.set(0); ty.set(0); };
  const leanTo = (e: PointerEvent<HTMLDivElement>) => {
    if (!tilt || reduce || disabled || grabbing || e.pointerType === "touch" || !root.current) return;
    const r = root.current.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
    ty.set(clamp(dx / (r.width / 2 + tiltReach * .4), -1, 1) * tiltMax);
    tx.set(-clamp(dy / (r.height / 2 + tiltReach * .4), -1, 1) * tiltMax);
  };
  const complete = () => {
    if (disabled || used || dropping) return;
    const finish = () => { setByHand(true); if (!controlled) setInner(true); setDropping(false); setPull(0); onTear?.(); };
    if (reduce) { finish(); return; }
    setDropping(true); timeout.current = setTimeout(finish, 320);
  };
  const distanceOf = (e: PointerEvent<HTMLDivElement>, start: Drag) => {
    const dx = (e.clientX - start.x) / fit, dy = (e.clientY - start.y) / fit;
    return Math.max(0, (vertical ? dy : dx) + Math.abs(vertical ? dx : dy) * .35);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || used || dropping || e.button !== 0 || drag.current) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId); setGrabbing(true); resetTilt();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    setPull(distanceOf(e, drag.current) * (1 - clamp(resistance, 0, .95) * .4));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    const distance = distanceOf(e, drag.current);
    drag.current = null; setGrabbing(false);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (e.type === "pointerup" && distance >= Math.max(stretch, tearAngle * 1.4)) complete();
    else setPull(0);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && drag.current) { drag.current = null; setGrabbing(false); setPull(0); return; }
    if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); complete(); }
  };
  const bodyW = vertical ? width : width - stubSize, bodyH = vertical ? height - stubSize : height;
  const shift = used && recenter ? stubSize / 2 : 0;
  const style = {
    "--tt-w": width + "px", "--tt-h": height + "px", "--tt-stub": stubSize + "px", "--tt-bg": background,
    "--tt-stub-bg": stubBackground || background, "--tt-ink": color,
    "--tt-edge": borderColor || "color-mix(in srgb, " + color + " 16%, transparent)", "--tt-edge-w": borderWidth,
    "--tt-body-w": bodyW + "px", "--tt-body-h": bodyH + "px", "--tt-fit": fit, height: height * fit,
  } as CSSProperties;
  return <div ref={root} className={"tear-ticket " + className} data-orientation={orientation} data-used={used ? "" : undefined}
    data-disabled={disabled ? "" : undefined} data-grabbing={grabbing ? "" : undefined} style={style}
    onPointerMove={leanTo} onPointerLeave={resetTilt}>
    <div className="tear-ticket__stage" style={{ transform: (vertical ? "translateY(" : "translateX(") + (shift * fit) + "px) scale(" + fit + ")" }}>
      <motion.div className="tear-ticket__plane" style={{ transform: plane }}>
        <div className="tear-ticket__piece">
          <div className="tear-ticket__paper" style={{ clipPath: "path('" + geo.body + "')" }}>
            <div className="tear-ticket__content">{children}</div>
          </div>
          {border && <svg className="tear-ticket__edge" viewBox={"0 0 " + width + " " + height} aria-hidden="true"><path d={geo.body}/></svg>}
        </div>
        {(!used || dropping) && <motion.div className="tear-ticket__piece tear-ticket__piece--stub" role="button" tabIndex={disabled || used ? -1 : 0}
          aria-label={ariaLabel} aria-disabled={disabled || undefined} aria-describedby={id}
          animate={{ x: vertical ? 0 : (dropping ? width : pull), y: vertical ? (dropping ? height : pull) : 0, rotate: reduce ? 0 : (dropping ? 12 : Math.min(tearAngle, pull * .12)), opacity: dropping ? 0 : 1 }}
          transition={grabbing || reduce ? { duration: 0 } : { duration: dropping ? .3 : .16 }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={key} onDragStart={e => e.preventDefault()}>
          <div className="tear-ticket__paper tear-ticket__paper--stub" style={{ clipPath: "path('" + geo.stub + "')" }}><div className="tear-ticket__stub">{stub}</div></div>
          {border && <svg className="tear-ticket__edge" viewBox={"0 0 " + width + " " + height} aria-hidden="true"><path d={geo.stub}/></svg>}
        </motion.div>}
      </motion.div>
    </div>
    {!used && <span id={id} className="tear-ticket__sr">Decorative stub. Drag or press Enter to detach.</span>}
    <span role="status" className="tear-ticket__sr">{used && byHand ? "Stub detached" : ""}</span>
  </div>;
}
