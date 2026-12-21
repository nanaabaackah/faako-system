import { useEffect, useState } from "react";
import { ErpStatusBadge } from "@faako/ui";
import { Link, NavLink, useLocation } from "react-router-dom";
import { groupNavItems } from "../app/navigation";
import {
  getWorkspaceSectionLink,
  isWorkspaceSectionActive,
} from "../app/workspaceNavigation";
import {
  FiLogOut,
  FiChevronLeft,
  FiChevronRight,
  FiUser,
  FiX,
} from "react-icons/fi";

const MOBILE_QUERY = "(max-width: 900px)";

const SideNav = ({
  className,
  style,
  isOpen,
  isCollapsed,
  activeModule,
  sections,
  visibleNavItems,
  navNotifications,
  formatNotificationCount,
  currentUser,
  onClose,
  onToggleCollapsed,
  onSignOut,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
}) => {
  const location = useLocation();
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(MOBILE_QUERY).matches;
  });
  const navGroups = groupNavItems(visibleNavItems);
  const countFor = (item) => Number(navNotifications[item.path] || 0);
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
            {navGroups.map((group) => (
              <div key={group.heading || "main"} className="erp-sidebar__group" role={group.heading ? "group" : undefined} aria-label={group.heading || undefined}>
                {group.heading ? <p className="erp-sidebar__group-heading" aria-hidden="true">{group.heading}</p> : null}
                {group.items.map((item) => {
                  const count = countFor(item);
                  return (
                    <Link
                      key={item.key}
                      to={item.to}
                      onClick={handleSelect}
                      title={isDesktopCollapsed ? item.label : undefined}
                      aria-label={isDesktopCollapsed ? item.label : undefined}
                      aria-current={activeModule?.key === item.key ? "page" : undefined}
                      className={activeModule?.key === item.key ? "is-active" : ""}
                    >
                      <item.Icon size={21} color="currentColor" variant="Linear" aria-hidden="true" />
                      <span className="erp-sidebar__rail-link-label">{item.label}</span>
                      {count > 0 ? (
                        <span className="erp-sidebar__rail-count" aria-label={`${count} pending`}>
                          {formatNotificationCount(count)}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="erp-sidebar__rail-footer">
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

          {sections.length && !isMobile ? (
          <>
          <div className="erp-sidebar__context-head">
            <strong className="erp-sidebar__context-title">{activeModule.label}</strong>
          </div>
          <nav className="erp-sidebar__context-nav" aria-label={`${activeModule.label} sections`}>
            {sections.map((section, index) => {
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
          </>
          ) : null}

          <nav className="erp-nav" aria-label="All admin modules">
            {navGroups.map((group) => (
              <div key={group.heading || "main"} className="erp-sidebar__group" role={group.heading ? "group" : undefined} aria-label={group.heading || undefined}>
                {group.heading ? <p className="erp-sidebar__group-heading" aria-hidden="true">{group.heading}</p> : null}
                {group.items.map((item) => {
                  const Icon = item.Icon;
                  const count = countFor(item);
                  const active = activeModule?.key === item.key;
                  return (
                    <Link
                      key={item.key}
                      to={item.to}
                      className={[active ? "active" : "", item.enabled === false ? "is-disabled" : ""].filter(Boolean).join(" ")}
                      aria-current={active ? "page" : undefined}
                      data-module-key={item.key}
                      data-module-group={item.group}
                      data-module-status={item.status}
                      data-module-state={item.state}
                      data-module-visibility={item.visibility}
                      data-module-status-label={item.statusLabel}
                      onClick={handleSelect}
                    >
                      <span className="nav-link-main">
                        <Icon size={18} color="currentColor" variant="Linear" className="nav-icon" aria-hidden="true" />
                        <span className="nav-link-label">
                          <span>{item.label}</span>
                          {item.badges?.length > 0 ? (
                            <span className="nav-module-badges" aria-label="Module state">
                              {item.badges.map((badge) => (
                                <ErpStatusBadge key={badge.key} badge={badge} className="nav-module-badge" />
                              ))}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {count > 0 ? (
                        <span className="nav-badge" aria-label={`${count} new ${item.label.toLowerCase()}`}>
                          {formatNotificationCount(count)}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            ))}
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
