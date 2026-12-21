import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatedLoadingState, ERPButtonGroup, ERPIconAction, ERPNotice, ERPSecondaryAction } from "@faako/ui";
import { FiAlertCircle, FiAlertTriangle, FiBell, FiCheckCircle, FiChevronRight, FiX } from "react-icons/fi";
import { apiGet, apiPost } from "../api/client";
import { formatNotificationCount } from "../app/navigation";
import { formatDateTime } from "../utils/formatters";

const PAGE_SIZE = 20;
const eventPresentation = (notification) => {
  if (notification.type === "RECOVERED") return { Icon: FiCheckCircle, tone: "success", label: "Recovered" };
  if (notification.incident?.severity === "CRITICAL") return { Icon: FiAlertCircle, tone: "error", label: "Critical" };
  if (notification.incident?.severity === "WARNING") return { Icon: FiAlertTriangle, tone: "warning", label: "Warning" };
  return { Icon: FiBell, tone: "info", label: "Update" };
};

export default function NotificationCentre({ items, counts, unreadCount, canReadIncidents, offline, onUnreadCount, onClose, onNavigate, triggerRef }) {
  const [filter, setFilter] = useState(canReadIncidents ? "all" : "attention");
  const [rows, setRows] = useState([]);
  const [nextBeforeId, setNextBeforeId] = useState(null);
  const [loadedFilter, setLoadedFilter] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const requestRef = useRef(0);
  const actionRef = useRef(false);
  const mountedRef = useRef(false);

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
    mountedRef.current = true;
    closeRef.current?.focus({ preventScroll: true });
    const outside = (event) => {
      if (!panelRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) onClose();
    };
    const onKeyDown = (event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, triggerRef]);

  const load = async ({ mode = filter, before = null } = {}) => {
    if (mode === "attention" || !canReadIncidents || offline || actionRef.current) return;
    const request = ++requestRef.current;
    setBusy(before ? "more" : "list");
    setError("");
    try {
      const query = new URLSearchParams({ take: String(PAGE_SIZE) });
      if (mode === "unread") query.set("unread", "true");
      if (before) query.set("beforeId", String(before));
      const payload = await apiGet(`/api/monitoring/notifications?${query}`);
      if (!mountedRef.current || request !== requestRef.current) return;
      const incoming = Array.isArray(payload.notifications) ? payload.notifications : [];
      setRows((previous) => before ? [...previous, ...incoming.filter((row) => !previous.some((item) => item.id === row.id))] : incoming);
      setNextBeforeId(payload.nextBeforeId || null);
      setLoadedFilter(mode);
      if (Number.isInteger(payload.unreadCount)) onUnreadCount(payload.unreadCount);
    } catch {
      if (mountedRef.current && request === requestRef.current) setError("Unable to load notifications.");
    } finally {
      if (mountedRef.current && request === requestRef.current) setBusy("");
    }
  };

  useEffect(() => {
    if (filter === "attention") {
      requestRef.current += 1;
      setBusy("");
      setError("");
      return;
    }
    if (offline) {
      requestRef.current += 1;
      setBusy("");
      return;
    }
    void load({ mode: filter });
    // A single request on filter selection or reconnection; no extra inbox polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, canReadIncidents, offline]);

  const markAll = async () => {
    if (actionRef.current || offline || !rows.length || busy) return;
    const throughId = Math.max(...rows.map((row) => row.id));
    actionRef.current = true;
    setBusy("read-all");
    setError("");
    try {
      const result = await apiPost("/api/monitoring/notifications/read-all", { throughId });
      if (!mountedRef.current) return;
      if (Number.isInteger(result.unreadCount)) onUnreadCount(result.unreadCount);
      setRows((previous) => filter === "unread" ? previous.filter((row) => row.id > throughId) : previous.map((row) => row.id <= throughId ? { ...row, readAt: row.readAt || new Date().toISOString() } : row));
      if (filter === "unread") {
        setNextBeforeId(null);
        setLoadedFilter("unread");
      }
    } catch {
      if (mountedRef.current) setError("Unable to mark notifications as read.");
    } finally {
      actionRef.current = false;
      if (mountedRef.current) setBusy("");
    }
  };

  const openIncident = async (notification) => {
    if (actionRef.current || busy || offline) return;
    const id = Number(notification.incidentId);
    if (!Number.isInteger(id) || id <= 0) return;
    if (notification.readAt) { onNavigate(`/system-health?incident=${id}`); return; }
    actionRef.current = true;
    setBusy(`read-${notification.id}`);
    setError("");
    try {
      const result = await apiPost(`/api/monitoring/notifications/${notification.id}/read`, {});
      if (!mountedRef.current) return;
      if (Number.isInteger(result.unreadCount)) onUnreadCount(result.unreadCount);
      onNavigate(`/system-health?incident=${id}`);
    } catch {
      if (mountedRef.current) setError("Unable to mark this notification as read. Try again.");
    } finally {
      actionRef.current = false;
      if (mountedRef.current) setBusy("");
    }
  };

  const effectiveFilter = canReadIncidents ? filter : "attention";
  const hasRows = loadedFilter === effectiveFilter && rows.length > 0;
  const showInitial = busy === "list" && loadedFilter !== effectiveFilter;
  return createPortal(
    <section ref={panelRef} id="workspace-notification-centre" className="erp-workspace-alerts__popover erp-notification-centre" aria-labelledby="workspace-notification-title">
      <header className="erp-notification-centre__header">
        <div><h2 id="workspace-notification-title">Notifications</h2><p>{canReadIncidents && unreadCount !== null ? `${formatNotificationCount(unreadCount)} unread incident messages` : "Outstanding actions"}</p></div>
        <ERPIconAction ref={closeRef} size="sm" label="Close notifications" onClick={onClose}><FiX /></ERPIconAction>
      </header>
      {canReadIncidents ? <ERPButtonGroup aria-label="Notification filters" className="erp-notification-centre__filters">
        {[["all", "All"], ["unread", "Unread"], ["attention", "Action required"]].map(([id, label]) =>
          <ERPSecondaryAction key={id} size="sm" aria-pressed={effectiveFilter === id} disabled={Boolean(busy && busy !== "list" && busy !== "more")} onClick={() => setFilter(id)}>{label}</ERPSecondaryAction>
        )}
      </ERPButtonGroup> : null}
      {offline ? <ERPNotice compact tone="offline" title="Offline" message="Reconnect to refresh or read notifications." /> : null}
      {error ? <ERPNotice compact tone="error" title={error} /> : null}
      {effectiveFilter === "attention" ? (
        <div className="erp-notification-centre__list" aria-label="Outstanding actions">
          {items.length ? items.map((item) => {
            const Icon = item.Icon || FiAlertCircle;
            return <button className="erp-notification-centre__row" key={item.to} type="button" onClick={() => onNavigate(item.to)}>
              <span className="erp-notification-centre__glyph" data-tone="warning"><Icon size={19} aria-hidden="true" /></span>
              <span className="erp-notification-centre__copy"><strong>{item.label}</strong><small>{formatNotificationCount(counts[item.path])} requiring attention</small></span><FiChevronRight aria-hidden="true" />
            </button>;
          }) : <p className="erp-notification-centre__empty">No outstanding actions.</p>}
        </div>
      ) : <>
        {showInitial ? <AnimatedLoadingState compact title="Loading notifications" message="" /> : null}
        {!showInitial && hasRows ? <div className="erp-notification-centre__list" aria-label="Incident notifications">
          {rows.map((notification) => {
            const { Icon, tone, label } = eventPresentation(notification);
            return <button className={`erp-notification-centre__row${notification.readAt ? "" : " is-unread"}`} type="button" key={notification.id} disabled={Boolean(busy) || offline} aria-busy={busy === `read-${notification.id}` || undefined} onClick={() => void openIncident(notification)}>
              <span className="erp-notification-centre__glyph" data-tone={tone}>{busy === `read-${notification.id}` ? <span className="ui-erp-action__spinner" aria-hidden="true" /> : <Icon size={19} aria-hidden="true" />}</span>
              <span className="erp-notification-centre__copy"><strong>{notification.title}</strong><small>{notification.message}</small><small>{label} · {formatDateTime(notification.createdAt)}</small></span>
              {!notification.readAt ? <span className="erp-notification-centre__unread" aria-label="Unread" /> : null}<FiChevronRight aria-hidden="true" />
            </button>;
          })}
        </div> : null}
        {!showInitial && !hasRows && loadedFilter === effectiveFilter && !error && !offline ? <p className="erp-notification-centre__empty">{effectiveFilter === "unread" ? "No unread notifications." : "No incident notifications."}</p> : null}
        <footer className="erp-notification-centre__footer">
          <ERPSecondaryAction size="sm" disabled={offline || Boolean(busy) || !rows.length || !unreadCount || loadedFilter !== effectiveFilter} loading={busy === "read-all"} loadingLabel="Marking as read" onClick={() => void markAll()}>Mark all as read</ERPSecondaryAction>
          {nextBeforeId && loadedFilter === effectiveFilter ? <ERPSecondaryAction size="sm" disabled={offline || Boolean(busy)} loading={busy === "more"} onClick={() => void load({ before: nextBeforeId })}>Load more</ERPSecondaryAction> : <ERPSecondaryAction size="sm" disabled={offline || Boolean(busy)} onClick={() => void load()}>{error ? "Retry" : "Refresh"}</ERPSecondaryAction>}
        </footer>
      </>}
    </section>,
    document.body,
  );
}
