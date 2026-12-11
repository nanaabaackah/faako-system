import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { apiGet } from "../api/client";
import { ErpStatusBadge } from "@faako/ui";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  getWorkspaceModule,
  getWorkspaceSections,
  getWorkspaceSectionLink,
  isWorkspaceSectionActive,
} from "../app/workspaceNavigation";
import {
  FiLogOut,
  FiChevronDown,
  FiChevronLeft,
  FiChevronRight,
  FiPlus,
  FiExternalLink,
  FiSearch,
  FiUser,
  FiX,
} from "react-icons/fi";

const MOBILE_QUERY = "(max-width: 900px)";

const getSearchShortcutLabel = () => {
  if (typeof navigator === "undefined") return "Ctrl K";
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? "Cmd K" : "Ctrl K";
};

const SideNav = ({
  className,
  style,
  isOpen,
  isCollapsed,
  hasContextualSubmenu,
  visibleNavItems,
  navNotifications,
  formatNotificationCount,
  currentUser,
  onOpen,
  onClose,
  onToggleCollapsed,
  onExpand,
  onSignOut,
  onOpenCommand,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
}) => {
  const location = useLocation();
  const searchFieldRef = useRef(null);
  const pendingSearchFocusRef = useRef(false);
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(MOBILE_QUERY).matches;
  });
  const [navQuery, setNavQuery] = useState("");
  const [publishedApps, setPublishedApps] = useState([]);
  const [publishedAppsLoading, setPublishedAppsLoading] = useState(false);
  const [healthMenuExpanded, setHealthMenuExpanded] = useState(true);
  const [showAllModules, setShowAllModules] = useState(false);
  const activeWorkspaceModule = getWorkspaceModule(visibleNavItems, location.pathname);
  const workspaceSections = getWorkspaceSections(activeWorkspaceModule, location.pathname, visibleNavItems);
  const canSeeHealth = visibleNavItems.some((item) => item.key === "system-health");

  useEffect(() => {
    setShowAllModules(false);
  }, [activeWorkspaceModule?.key]);

  useEffect(() => {
    if (!canSeeHealth || isMobile) {
      setPublishedApps([]);
      return undefined;
    }
    let active = true;
    setPublishedAppsLoading(true);
    apiGet("/api/monitoring/published-apps", { fallbackMessage: "Unable to load published apps" })
      .then((payload) => {
        if (!active) return;
        setPublishedApps(Array.isArray(payload?.apps) ? payload.apps : []);
      })
      .catch(() => { if (active) setPublishedApps([]); })
      .finally(() => { if (active) setPublishedAppsLoading(false); });
    return () => { active = false; };
  }, [canSeeHealth, isMobile]);

  const isDesktopCollapsed = isCollapsed && !isMobile;

  const displayName =
    currentUser?.fullName ||
    [currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(" ") ||
    currentUser?.email ||
    "Guest";
  const displayEmail = currentUser?.email || "No email available";
  const roleLabel = currentUser?.role?.name || currentUser?.roleName || "Admin workspace";
  const userInitials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "GU";
  const searchShortcutLabel = useMemo(() => getSearchShortcutLabel(), []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const media = window.matchMedia(MOBILE_QUERY);
    const handleChange = () => setIsMobile(media.matches);
    handleChange();
    if (media.addEventListener) {
      media.addEventListener("change", handleChange);
    } else {
      media.addListener(handleChange);
    }
    return () => {
      if (media.removeEventListener) {
        media.removeEventListener("change", handleChange);
      } else {
        media.removeListener(handleChange);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (onOpenCommand) {
          onOpenCommand();
          return;
        }
        pendingSearchFocusRef.current = true;
        if (isMobile && !isOpen) {
          onOpen?.();
          return;
        }
        if (!isMobile && isCollapsed) {
          onExpand?.();
          return;
        }
        searchFieldRef.current?.focus();
        searchFieldRef.current?.select?.();
        pendingSearchFocusRef.current = false;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isCollapsed, isMobile, isOpen, onExpand, onOpen, onOpenCommand]);

  useEffect(() => {
    if (!pendingSearchFocusRef.current) return;
    if (isMobile && !isOpen) return;
    if (!isMobile && isCollapsed) return;
    if (typeof window === "undefined") return;
    const frame = window.requestAnimationFrame(() => {
      searchFieldRef.current?.focus();
      searchFieldRef.current?.select?.();
      pendingSearchFocusRef.current = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isCollapsed, isMobile, isOpen]);

  const filteredNavItems = useMemo(() => {
    const term = navQuery.trim().toLowerCase();
    if (!term) return visibleNavItems;
    return visibleNavItems.filter((item) =>
      [item.label, item.to, item.module]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term))
    );
  }, [navQuery, visibleNavItems]);

  const handleSelect = () => {
    if (isMobile) {
      onClose?.();
    }
  };

  const handleSignOutClick = () => {
    onClose?.();
    onSignOut?.();
  };

  return (
    <>
      <aside
        className={[className, isDesktopCollapsed ? "is-main-menu-collapsed" : ""].filter(Boolean).join(" ")}
        id="erp-sidebar"
        style={style}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
      >
        <div className="erp-sidebar__rail">
          <div className="erp-sidebar__rail-header">
            <NavLink className="erp-sidebar__rail-brand" to="/dashboard" title="Faako dashboard" onClick={handleSelect} aria-label="Faako dashboard">
              <img src="/imgs/dev-logo.png" alt="" />
            </NavLink>
            <span className="erp-sidebar__rail-title">Faako <small>DEV ERP</small></span>
            <button
              type="button"
              className="erp-sidebar__rail-toggle"
              onClick={onToggleCollapsed}
              aria-label={isDesktopCollapsed ? "Expand main menu" : "Collapse main menu"}
              aria-expanded={!isDesktopCollapsed}
              title={isDesktopCollapsed ? "Expand main menu" : "Collapse main menu"}
            >
              {isDesktopCollapsed ? <FiChevronRight aria-hidden="true" /> : <FiChevronLeft aria-hidden="true" />}
            </button>
          </div>
          <nav className="erp-sidebar__rail-nav" aria-label="Main module navigation">
            {visibleNavItems.map((item) => {
              const count = Number(navNotifications[item.to] || 0);
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  end={item.to === "/dashboard"}
                  onClick={handleSelect}
                  title={isDesktopCollapsed ? item.label : undefined}
                  aria-label={isDesktopCollapsed ? item.label : undefined}
                  className={({ isActive }) => isActive ? "is-active" : ""}
                >
                  <item.Icon size={21} color="currentColor" variant="Linear" aria-hidden="true" />
                  <span className="erp-sidebar__rail-link-label">{item.label}</span>
                  {count > 0 ? (
                    <span className="erp-sidebar__rail-count" aria-label={`${count} pending`}>
                      {formatNotificationCount(count)}
                    </span>
                  ) : null}
                </NavLink>
              );
            })}
          </nav>
          <div className="erp-sidebar__rail-footer">
            <button type="button" className="erp-sidebar__rail-action" onClick={onOpenCommand}
              title="Search modules" aria-label="Search modules">
              <FiSearch aria-hidden="true" />
              <span>Search</span>
            </button>
            <NavLink to="/profile" onClick={handleSelect} className="erp-sidebar__rail-profile"
              title={isDesktopCollapsed ? displayName : undefined}
              aria-label={isDesktopCollapsed ? `Profile for ${displayName}` : undefined}>
              <span className="erp-sidebar__avatar" aria-hidden="true">{userInitials}</span>
              <span className="erp-sidebar__rail-profile-name">{displayName}</span>
            </NavLink>
            <button type="button" className="erp-sidebar__rail-action" onClick={handleSignOutClick}
              title="Sign out" aria-label="Sign out">
              <FiLogOut aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
        <div className="erp-sidebar__panel">
          <div className="erp-sidebar__header">
            <div className="erp-sidebar__brand">
              <span className="erp-sidebar__brand-mark" aria-hidden="true">
                <img src="/imgs/dev-logo.png" alt="Brand Logo" />
              </span>
              <div className="erp-sidebar__brand-copy">
                <span className="erp-sidebar__brand-kicker">{roleLabel}</span>
                <span className="erp-sidebar__brand-title">DEV ERP</span>
              </div>
            </div>
            <button
              className="erp-sidebar__close"
              type="button"
              onClick={onClose}
              aria-label="Close navigation"
            >
              <FiX aria-hidden="true" />
            </button>
          </div>

          {hasContextualSubmenu && !isMobile ? (
          <>
          <div className="erp-sidebar__context-head">
            <strong className="erp-sidebar__context-title">{activeWorkspaceModule?.label || "Workspace"}</strong>
            <button type="button" className="erp-sidebar__context-action"
              onClick={onOpenCommand} aria-label="Find a module or action" title="Find a module or action">
              <FiPlus aria-hidden="true" />
            </button>
          </div>
          <nav className="erp-sidebar__context-nav" aria-label={`${activeWorkspaceModule?.label || "Workspace"} sections`}>
            {workspaceSections.map((section, index) => {
              const Icon = section.Icon;
              const active = isWorkspaceSectionActive(section, location.pathname, location.hash, index);
              return (
                <Link key={section.anchor || section.to}
                  to={getWorkspaceSectionLink(section, location.pathname)}
                  className={active ? "is-active" : ""}
                  aria-current={active ? "location" : undefined}
                  onClick={handleSelect}>
                  <Icon aria-hidden="true" />
                  <span>{section.label}</span>
                </Link>
              );
            })}
          </nav>
          {activeWorkspaceModule?.key === "system-health" && (
            <div className="erp-sidebar__published-apps">
              <button type="button" className="erp-nav-apps__toggle"
                aria-expanded={healthMenuExpanded} aria-controls="erp-contextual-published-apps"
                onClick={() => setHealthMenuExpanded((value) => !value)}>
                <span>Published apps</span>
                <FiChevronDown className={healthMenuExpanded ? "is-open" : ""} aria-hidden="true" />
              </button>
              {healthMenuExpanded ? (
                <div id="erp-contextual-published-apps" className="erp-nav-apps__list">
                  {publishedApps.map((app) => (
                    <a key={app.id} href={app.url} target="_blank" rel="noopener noreferrer">
                      <span className={`erp-nav-apps__dot is-${app.status}`} aria-hidden="true" />
                      <span className="erp-nav-apps__name">{app.name}</span>
                      <FiExternalLink aria-hidden="true" />
                    </a>
                  ))}
                  {!publishedApps.length ? (
                    <p className="erp-nav-apps__empty">
                      {publishedAppsLoading ? "Loading published apps…" : "No verified app links available."}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
          </>
          ) : null}

          <label className="erp-sidebar__search" htmlFor="erp-sidebar-search">
            <FiSearch aria-hidden="true" />
            <input
              id="erp-sidebar-search"
              ref={searchFieldRef}
              type="search"
              value={navQuery}
              onChange={(event) => { setNavQuery(event.target.value); if (event.target.value.trim()) setShowAllModules(true); }}
              placeholder="Search modules..."
            />
            <span className="erp-sidebar__search-hint">{searchShortcutLabel}</span>
          </label>

          <button type="button" className="erp-sidebar__browse-toggle"
            aria-expanded={showAllModules} aria-controls="erp-all-modules"
            onClick={() => setShowAllModules((open) => !open)}>
            <span>All modules</span>
            <FiChevronDown className={showAllModules ? "is-open" : ""} aria-hidden="true" />
          </button>
          <nav id="erp-all-modules" className={`erp-nav${showAllModules ? " is-expanded" : ""}`} aria-label="All admin modules">
            {filteredNavItems.length > 0 ? (
              filteredNavItems.map((item) => {
                const Icon = item.Icon;
                const count = Number(navNotifications[item.to] || 0);
                const hasNotification = count > 0;
                const moduleBadges = Array.isArray(item.badges) ? item.badges : [];
                const collapsedNavLabel = hasNotification
                  ? `${item.label}, ${count} new`
                  : item.label;

                return (
                  <Fragment key={item.to}>
                    <NavLink
                    to={item.to}
                    end={item.to === "/dashboard"}
                    className={({ isActive }) =>
                      [isActive ? "active" : "", item.enabled === false ? "is-disabled" : ""]
                        .filter(Boolean)
                        .join(" ")
                    }
                    data-module-key={item.key}
                    data-module-group={item.group}
                    data-module-status={item.status}
                    data-module-state={item.state}
                    data-module-visibility={item.visibility}
                    data-module-status-label={item.statusLabel}
                    onClick={handleSelect}
                    title={isDesktopCollapsed ? collapsedNavLabel : undefined}
                    aria-label={isDesktopCollapsed ? collapsedNavLabel : undefined}
                  >
                    <span className="nav-link-main">
                      <Icon
                        size={18}
                        color="currentColor"
                        variant="Linear"
                        className="nav-icon"
                        aria-hidden="true"
                      />
                      <span className="nav-link-label">
                        <span>{item.label}</span>
                        {moduleBadges.length > 0 ? (
                          <span className="nav-module-badges" aria-label="Module state">
                            {moduleBadges.map((badge) => (
                              <ErpStatusBadge key={badge.key} badge={badge} className="nav-module-badge" />
                            ))}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    {hasNotification ? (
                      <span
                        className="nav-badge"
                        aria-label={`${count} new ${item.label.toLowerCase()}`}
                      >
                        {formatNotificationCount(count)}
                      </span>
                    ) : null}
                  </NavLink>
                  {item.key === "system-health" && !isDesktopCollapsed && !isMobile && (
                    <div className="erp-nav-apps">
                      <button type="button" className="erp-nav-apps__toggle"
                        aria-expanded={healthMenuExpanded} aria-controls="erp-published-apps"
                        onClick={() => setHealthMenuExpanded((value) => !value)}>
                        <span>Published apps</span>
                        <FiChevronDown className={healthMenuExpanded ? "is-open" : ""} aria-hidden="true" />
                      </button>
                      {healthMenuExpanded && (
                        <div id="erp-published-apps" className="erp-nav-apps__list">
                          {publishedApps.map((app) => (
                            <a key={app.id} href={app.url} target="_blank" rel="noopener noreferrer"
                              title={`Open ${app.name} in a new tab`}>
                              <span className={`erp-nav-apps__dot is-${app.status}`} aria-hidden="true" />
                              <span className="erp-nav-apps__name">{app.name}</span>
                              <FiExternalLink aria-hidden="true" />
                            </a>
                          ))}
                          {!publishedApps.length && (
                            <p className="erp-nav-apps__empty">
                              {publishedAppsLoading ? "Loading published apps…" : "No verified app links available."}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  </Fragment>
                );
              })
            ) : (
              <p className="erp-sidebar__empty" role="status" aria-live="polite">
                No modules match "{navQuery.trim()}".
              </p>
            )}
          </nav>

          <div className="erp-sidebar__footer">
            <button
              className="erp-sidebar__cta"
              type="button"
              onClick={handleSignOutClick}
              title={isDesktopCollapsed ? "Sign out" : undefined}
              aria-label={isDesktopCollapsed ? "Sign out" : undefined}
            >
              <FiLogOut aria-hidden="true" />
              <span>Sign out</span>
            </button>
            <NavLink
              to="/profile"
              className="erp-sidebar__profile"
              onClick={handleSelect}
              title={isDesktopCollapsed ? displayName : undefined}
              aria-label={isDesktopCollapsed ? `Profile for ${displayName}` : undefined}
            >
              <span className="erp-sidebar__avatar" aria-hidden="true">
                {userInitials}
              </span>
              <span className="erp-sidebar__profile-copy">
                <span className="erp-sidebar__profile-name">{displayName}</span>
                <span className="erp-sidebar__profile-email">{displayEmail}</span>
              </span>
              <FiUser className="erp-sidebar__profile-icon" aria-hidden="true" />
            </NavLink>
          </div>
        </div>
      </aside>
      <button
        className={`nav-scrim ${isOpen ? "is-open" : ""}`}
        type="button"
        aria-label="Close navigation"
        onClick={onClose}
      />
    </>
  );
};

export default SideNav;
