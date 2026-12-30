// Adapted from the React Bits TearTicket JavaScript + CSS source supplied for
// the Travel With Ease pack. SVG perforations, drag/keyboard tear and
// the automatic tear are visual only; no ticket state is sent to any API. The image
// and parallax layer of the original is omitted because packs never use it.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { motion, useMotionTemplate, useReducedMotion, useSpring } from "motion/react";
import { buildTicketGeometry } from "./ticket-geometry";

export { buildTicketGeometry };

const spring = { stiffness: 220, damping: 24, mass: .6 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type TearTicketProps = {
  children?: ReactNode; stub?: ReactNode; orientation?: "horizontal" | "vertical";
  torn?: boolean; defaultTorn?: boolean; onTear?: () => void;
  width?: number; height?: number; stubSize?: number; radius?: number; holes?: number; holeSize?: number; notch?: number; roughness?: number;
  tearAngle?: number; stretch?: number; resistance?: number; rotate?: number; tilt?: boolean; tiltMax?: number; tiltReach?: number;
  perspective?: number; background?: string; color?: string; border?: boolean; borderColor?: string; borderWidth?: number;
  /** When false, the outline skips the perforation so the tear line stays see-through. */
  strokePerforation?: boolean;
  stubBackground?: string; recenter?: boolean; disabled?: boolean; ariaLabel?: string; className?: string;
};
type Drag = { id: number; x: number; y: number };

export function TearTicket({
  children = null, stub = null, orientation = "horizontal", torn, defaultTorn = false, onTear,
  width = 460, height = 250, stubSize = 150, radius = 16, holes = 12, holeSize = 6, notch = 3, roughness = 0,
  tearAngle = 30, stretch = 30, resistance = .45, rotate = 4, tilt = true, tiltMax = 9, tiltReach = 260,
  perspective = 1000, background = "#1c1c1e", color = "#f5f5f5", border = true, borderColor = "", borderWidth = 1, strokePerforation = true,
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
          {border && <svg className="tear-ticket__edge" viewBox={"0 0 " + width + " " + height} aria-hidden="true"><path d={strokePerforation ? geo.body : geo.bodyEdge}/></svg>}
        </div>
        {(!used || dropping) && <motion.div className="tear-ticket__piece tear-ticket__piece--stub" role="button" tabIndex={disabled || used ? -1 : 0}
          aria-label={ariaLabel} aria-disabled={disabled || undefined} aria-describedby={id}
          animate={{ x: vertical ? 0 : (dropping ? width : pull), y: vertical ? (dropping ? height : pull) : 0, rotate: reduce ? 0 : (dropping ? 12 : Math.min(tearAngle, pull * .12)), opacity: dropping ? 0 : 1 }}
          transition={grabbing || reduce ? { duration: 0 } : { duration: dropping ? .3 : .16 }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={key} onDragStart={e => e.preventDefault()}>
          <div className="tear-ticket__paper tear-ticket__paper--stub" style={{ clipPath: "path('" + geo.stub + "')" }}><div className="tear-ticket__stub">{stub}</div></div>
          {border && <svg className="tear-ticket__edge" viewBox={"0 0 " + width + " " + height} aria-hidden="true"><path d={strokePerforation ? geo.stub : geo.stubEdge}/></svg>}
        </motion.div>}
      </motion.div>
    </div>
    {!used && <span id={id} className="tear-ticket__sr">Decorative stub. Drag or press Enter to detach.</span>}
    <span role="status" className="tear-ticket__sr">{used && byHand ? "Stub detached" : ""}</span>
  </div>;
}
