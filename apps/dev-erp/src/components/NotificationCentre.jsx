import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ERPIconAction } from "@faako/ui";
import { FiX } from "react-icons/fi";
import { formatNotificationCount } from "../app/navigation";
import NotificationInbox from "./NotificationInbox";

/** The topbar panel. */
export default function NotificationCentre({ inbox, showPageLink, onClose, onNavigate, triggerRef }) {
  const { canReadIncidents, unreadCount } = inbox;
  const panelRef = useRef(null);
  const closeRef = useRef(null);

  // Render outside the clipped mobile topbar (and its backdrop-filter containing block).
  useLayoutEffect(() => {
    const position = () => {
      const panel = panelRef.current;
      const trigger = triggerRef.current;
      if (!panel || !trigger) return;
      const mobile = window.matchMedia("(max-width: 900px)").matches;
      const anchor = (mobile ? trigger.closest(".erp-topbar") || trigger : trigger).getBoundingClientRect();
      const viewport = window.visualViewport;
      const height = viewport?.height ?? window.innerHeight;
      const width = document.documentElement.clientWidth;
      const top = Math.max(8, anchor.bottom + 8);
      const bottomNav = mobile ? document.querySelector(".mobile-tabbar")?.getBoundingClientRect().height || 0 : 0;
      Object.assign(panel.style, {
        top: `${top}px`,
        left: mobile ? "12px" : "auto",
        right: mobile ? "12px" : `${Math.max(12, width - anchor.right)}px`,
        maxHeight: `${Math.max(0, Math.min(mobile ? height : 560, height - top - bottomNav - 12))}px`,
      });
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.visualViewport?.removeEventListener("resize", position);
    };
  }, [triggerRef]);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const outside = (event) => {
      if (!panelRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) onClose();
    };
    const onKeyDown = (event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, triggerRef]);

  return createPortal(
    <section ref={panelRef} id="workspace-notification-centre" className="erp-workspace-alerts__popover erp-notification-centre" aria-labelledby="workspace-notification-title">
      <header className="erp-notification-centre__header">
        <div><h2 id="workspace-notification-title">Notifications</h2><p>{canReadIncidents && unreadCount !== null ? `${formatNotificationCount(unreadCount)} unread incident messages` : "Outstanding actions"}</p></div>
        <ERPIconAction ref={closeRef} size="sm" label="Close notifications" onClick={onClose}><FiX /></ERPIconAction>
      </header>
      <NotificationInbox {...inbox} onNavigate={onNavigate} />
      {showPageLink ? <Link className="erp-notification-centre__all" to="/notifications" onClick={onClose}>All notifications and sent emails</Link> : null}
    </section>,
    document.body,
  );
}
