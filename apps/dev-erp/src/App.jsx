import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  Link,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { OfflineStatusBadge, useOnlineStatus } from "@faako/offline-sync";
import {
  HambergerMenu,
} from "iconsax-react";
import { FiSearch, FiBell, FiX, FiArrowUpRight } from "react-icons/fi";
import ThemeToggle from "./components/ThemeToggle";
import ErrorBoundary from "./components/ErrorBoundary";
import SideNav from "./components/SideNav";
import NotificationCentre from "./components/NotificationCentre";
import { NotificationContext } from "./components/notificationContext";
import useScrollAnimations from "./hooks/useScrollAnimations";
import { apiGet, apiPost } from "./api/client";
import {
  AppBottomBar,
  AppUpdateNotice,
  AnimatedLoadingState,
  ERPNotice,
  ErpMobileBottomNavFrame,
  ErpPageContent,
  ErpShellTopbar,
  ErpStatusBadge,
  useSidebarCollapsedState,
} from "@faako/ui";
import {
  observeElementHeightVar,
} from "@faako/utils";
import {
  clearAuthStore,
  refreshAuthSession,
  useAuthSnapshot,
} from "./auth/authStore";
import { canAccessPath, getDefaultPathForUser, getModuleKeyForPath, isModuleTurnedOff, isRentOnlyUser } from "./utils/moduleAccess";
import { DEV_ERP_LEGACY_ROUTES } from "./config/adminModules";
import {
  addSessionInvalidListener,
} from "./utils/authSession";
import { hydrateDisplayCurrencyRate } from "./utils/displayCurrency";
import {
  getWorkspaceModule,
  getWorkspaceSections,
  getWorkspaceSectionLink,
  isWorkspaceSectionActive,
} from "./app/workspaceNavigation";
import { getModulePages } from "./app/modulePages";
import {
  formatNotificationCount,
  getTitleForPath,
  getTopbarLabel,
  getVisibleMobileTabItems,
  getVisibleNavItems,
} from "./app/navigation";

const Login = lazy(() => import("./pages/Login/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard/Dashboard"));
const Projects = lazy(() => import("./pages/Projects/Projects"));
const Bookings = lazy(() => import("./pages/Bookings/Bookings"));
const PublicBooking = lazy(() => import("./pages/PublicBooking/PublicBooking"));
const Organizations = lazy(() => import("./pages/Organizations/Organizations"));
const Profile = lazy(() => import("./pages/Profile/Profile"));
const SystemHealth = lazy(() => import("./pages/SystemHealth/SystemHealth"));
const Reports = lazy(() => import("./pages/Reports/Reports"));
const Proposals = lazy(() => import("./pages/Proposals/Proposals"));
const ProposalClientView = lazy(() => import("./pages/Proposals/ProposalClientView"));
const StructuredProposalWorkspace = lazy(() => import("./pages/Proposals/StructuredProposalWorkspace"));
const InteractiveProposalClient = lazy(() => import("./pages/Proposals/InteractiveProposalClient"));
const FaakoOnboarding = lazy(() => import("./pages/FaakoOnboarding/FaakoOnboarding"));
const Settings = lazy(() => import("./pages/Settings/Settings"));
const AuditLogs = lazy(() => import("./pages/AuditLogs/AuditLogs"));
const Clients = lazy(() => import("./pages/Clients/Clients"));
const PortfolioOverview = lazy(() => import("./pages/Portfolio/PortfolioOverview"));
const PortfolioProfile = lazy(() => import("./pages/Portfolio/PortfolioProfile"));
const PortfolioExperience = lazy(() => import("./pages/Portfolio/PortfolioExperience"));
const PortfolioProjects = lazy(() => import("./pages/Portfolio/PortfolioProjects"));
const PortfolioArticles = lazy(() => import("./pages/Portfolio/PortfolioArticles"));
const PortfolioMedia = lazy(() => import("./pages/Portfolio/PortfolioMedia"));
const ClientDetail = lazy(() => import("./pages/Clients/ClientDetail"));
const ClientMatches = lazy(() => import("./pages/Clients/ClientMatches"));
const ProfileSettings = lazy(() => import("./pages/Settings/ProfileSettings"));
const AppointmentSettings = lazy(() => import("./pages/Settings/AppointmentSettings"));
const IntegrationSettings = lazy(() => import("./pages/Settings/IntegrationSettings"));
const ModuleSettings = lazy(() => import("./pages/Settings/ModuleSettings"));
const Rent = lazy(() => import("./pages/Rent/Rent"));
const UserControl = lazy(() => import("./pages/UserControl/UserControl"));
const SetupAccount = lazy(() => import("./pages/SetupAccount/SetupAccount"));
const Accounting = lazy(() => import("./pages/Accounting/Accounting"));
const FinancePayments = lazy(() => import("./pages/Finance/FinancePayments"));
const FinanceReports = lazy(() => import("./pages/Finance/FinanceReports"));
const Notifications = lazy(() => import("./pages/Notifications/Notifications"));
const Invoicing = lazy(() => import("./pages/Invoicing/Invoicing"));
const InvoiceView = lazy(() => import("./pages/InvoiceView/InvoiceView"));
const ErrorPage = lazy(() => import("./pages/ErrorPage/ErrorPage"));

const NAV_SWIPE_CLOSE_THRESHOLD = 72;
const NAV_SWIPE_VERTICAL_TOLERANCE = 72;
const NAV_SWIPE_MIN_HORIZONTAL_DELTA = 12;

const SEARCH_SHORTCUT = /Mac|iPhone|iPad/i.test(typeof navigator === "undefined" ? "" : navigator.platform) ? "⌘ K" : "Ctrl K";

const RouteFallback = ({ embedded = false }) => (
  <AnimatedLoadingState
    page
    embedded={embedded}
    variant="dashboard"
    title="Loading Dev ERP"
    message=""
    className={embedded ? "dev-erp-page-skeleton" : ""}
    
  />
);

const PrivateRoute = ({ authReady, currentUser, children }) => {
  if (!authReady) {
    return <RouteFallback />;
  }

  return currentUser ? children : <Navigate to="/login" />;
};

const getInitialTheme = () => {
  const stored = localStorage.getItem("theme");
  if (stored === "light" || stored === "dark") return stored;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
};

const AppShell = ({ children, theme, onToggleTheme, currentUser }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const isRentScopedUser = isRentOnlyUser(currentUser);
  const visibleNavItems = useMemo(() => getVisibleNavItems(currentUser), [currentUser]);
  const visibleMobileTabItems = getVisibleMobileTabItems(currentUser);
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useSidebarCollapsedState({
    storageKey: "dev-erp.main-menu-collapsed",
  });
  const [navSwipeOffset, setNavSwipeOffset] = useState(0);
  const [isNavDragging, setIsNavDragging] = useState(false);
  const [navNotifications, setNavNotifications] = useState({});
  const [incidentUnreadCount, setIncidentUnreadCount] = useState(null);
  const notificationRevision = useRef(0);
  const notificationTriggerRef = useRef(null);
  const canReadIncidentNotifications = !isRentScopedUser && canAccessPath(currentUser, "/system-health") && (currentUser?.role?.name === "Admin" || currentUser?.roleName === "Admin" || (currentUser?.role?.permissions?.capabilities || currentUser?.capabilities || []).includes("INCIDENT_VIEW"));
  const updateIncidentUnreadCount = useCallback((count) => { notificationRevision.current += 1; setIncidentUnreadCount(count); }, []);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [showNotifications, setShowNotifications] = useState(false);
  const closeNotifications = useCallback(() => { setShowNotifications(false); notificationTriggerRef.current?.focus(); }, []);
  const navigateNotification = useCallback((path) => { setShowNotifications(false); navigate(path); }, [navigate]);
  const commandInputRef = useRef(null);

  useEffect(() => {
    if (!isCommandOpen) return undefined;
    const frame = window.requestAnimationFrame(() => commandInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [isCommandOpen]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandQuery("");
        setIsCommandOpen(true);
      }
      if (event.key === "Escape") {
        setIsCommandOpen(false);
        setShowNotifications(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const shellRef = useRef(null);
  const topbarRef = useRef(null);
  const tabsRef = useRef(null);
  const navSwipeRef = useRef({
    active: false,
    horizontal: false,
    startX: 0,
    startY: 0,
  });

  const isMobileViewport = () =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 1024px)").matches;

  const resetNavSwipe = () => {
    navSwipeRef.current = {
      active: false,
      horizontal: false,
      startX: 0,
      startY: 0,
    };
    setIsNavDragging(false);
    setNavSwipeOffset(0);
  };

  useEffect(() => {
    setIsNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    document.body.classList.toggle("nav-open", isNavOpen);
    return () => document.body.classList.remove("nav-open");
  }, [isNavOpen]);

  useEffect(() => {
    if (isNavOpen) return;
    resetNavSwipe();
  }, [isNavOpen]);

  useEffect(() => {
    const fallbackHeight =
      typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches
        ? 68
        : 72;

    return observeElementHeightVar({
      source: topbarRef.current,
      target: shellRef.current,
      cssVar: "--topbar-height",
      fallback: fallbackHeight,
    });
  }, []);

  useEffect(() => {
    // Reset counts when the authenticated scope changes, even when offline.
    setNavNotifications({});
    setIncidentUnreadCount(null);
    setShowNotifications(false);
    if (isOffline) return undefined;

    let isCanceled = false;
    let inFlight = false;
    const loadNavNotifications = async () => {
      if (!currentUser) {
        if (!isCanceled) setNavNotifications({});
        return;
      }

      if (isCanceled || inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      const revision = notificationRevision.current;
      try {
        const payload = await apiGet("/api/notifications/summary", {
          fallbackMessage: "Unable to refresh notifications",
        });
        if (!isCanceled) {
          if (revision === notificationRevision.current && Number.isInteger(payload.incidentUnreadCount)) setIncidentUnreadCount(payload.incidentUnreadCount);
          setNavNotifications((previous) => {
            const next = { ...payload.counts };
            // Partial failures must not look like resolved obligations.
            for (const path of payload.unavailable || []) {
              if (path.startsWith("/") && Object.hasOwn(previous, path)) next[path] = previous[path];
            }
            return next;
          });
        }
      } catch {
        // Keep the last successful counts on transient network failures.
      } finally {
        inFlight = false;
      }
    };

    void loadNavNotifications();
    const intervalId = window.setInterval(loadNavNotifications, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void loadNavNotifications();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      isCanceled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [currentUser, isOffline, isRentScopedUser]);

  const handleSignOut = async () => {
    try {
      await apiPost("/api/auth/logout");
    } catch {
      // local cleanup still happens even if network logout fails
    }
    clearAuthStore();
    navigate("/login");
  };

  const handleSidebarTouchStart = (event) => {
    if (!isNavOpen || !isMobileViewport()) return;
    const touch = event.touches?.[0];
    if (!touch) return;

    navSwipeRef.current = {
      active: true,
      horizontal: false,
      startX: touch.clientX,
      startY: touch.clientY,
    };
    setIsNavDragging(false);
    setNavSwipeOffset(0);
  };

  const handleSidebarTouchMove = (event) => {
    if (!isNavOpen || !isMobileViewport()) return;
    const touch = event.touches?.[0];
    if (!touch || !navSwipeRef.current.active) return;

    const deltaX = touch.clientX - navSwipeRef.current.startX;
    const deltaY = touch.clientY - navSwipeRef.current.startY;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    if (!navSwipeRef.current.horizontal) {
      if (absY > NAV_SWIPE_VERTICAL_TOLERANCE && absY > absX) {
        resetNavSwipe();
        return;
      }

      if (absX < NAV_SWIPE_MIN_HORIZONTAL_DELTA || absX < absY) {
        return;
      }

      navSwipeRef.current.horizontal = true;
    }

    if (deltaX >= 0) {
      setNavSwipeOffset(0);
      return;
    }

    setIsNavDragging(true);
    setNavSwipeOffset(Math.max(deltaX, -320));
    event.preventDefault();
  };

  const handleSidebarTouchEnd = () => {
    if (!isNavOpen || !isMobileViewport()) return;
    const shouldClose = navSwipeOffset <= -NAV_SWIPE_CLOSE_THRESHOLD;
    resetNavSwipe();
    if (shouldClose) {
      setIsNavOpen(false);
    }
  };

  const sidebarClassName = [
    "erp-sidebar",
    isNavOpen ? "is-open" : "",
    isNavDragging ? "is-dragging" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const sidebarStyle =
    isNavOpen && navSwipeOffset !== 0 ? { transform: `translateX(${navSwipeOffset}px)` } : undefined;
  const topbarLabel = getTopbarLabel(location.pathname);
  const workspaceModule = getWorkspaceModule(visibleNavItems, location.pathname);
  const allSections = getWorkspaceSections(workspaceModule, location.pathname, currentUser);
  const workspaceSections = allSections.length > 1 ? allSections : [];
  const hasContextualSubmenu = workspaceSections.length > 0;
  // On a phone the tabs scroll sideways, so bring the current one into view.
  useEffect(() => {
    const tabs = tabsRef.current;
    const active = tabs?.querySelector("[aria-current]");
    if (active) tabs.scrollLeft = active.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - active.offsetWidth) / 2;
  }, [location.pathname, location.hash, workspaceModule?.key]);
  // Scroll to actual module sections; these tabs do not invent new routes.
  useEffect(() => {
    if (!location.hash) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.pathname, location.hash]);

  // The one search: every menu item, plus the pages inside it.
  const commandItems = visibleNavItems.flatMap((item) => [
    item,
    ...getModulePages(item.key)
      .filter((page) => page.to !== item.to && canAccessPath(currentUser, page.to))
      .map((page) => ({ ...page, Icon: item.Icon, label: `${item.label}: ${page.label}` })),
  ]).filter((item) => item.label.toLowerCase().includes(commandQuery.trim().toLowerCase()));
  const notificationInbox = useMemo(() => ({
    items: visibleNavItems.filter((item) => Number(navNotifications[item.path] || 0) > 0), counts: navNotifications,
    unreadCount: incidentUnreadCount, canReadIncidents: canReadIncidentNotifications, offline: isOffline, onUnreadCount: updateIncidentUnreadCount,
  }), [visibleNavItems, navNotifications, incidentUnreadCount, canReadIncidentNotifications, isOffline, updateIncidentUnreadCount]);
  const notificationItems = notificationInbox.items;
  const notificationCount = notificationItems.reduce((total, item) => total + Number(navNotifications[item.path] || 0), 0);

  return (
    <div
      ref={shellRef}
      className={[
        "erp-shell",
        isOffline ? "is-offline" : "",
        isSidebarCollapsed ? "is-main-menu-collapsed" : "",
        hasContextualSubmenu ? "has-contextual-submenu" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="erp-workspace-frame">
      <div className="erp-workspace-sidebar">
      <SideNav
        className={sidebarClassName}
        style={sidebarStyle}
        isOpen={isNavOpen}
        isCollapsed={isSidebarCollapsed}
        activeModule={workspaceModule}
        sections={workspaceSections}
        visibleNavItems={visibleNavItems}
        navNotifications={navNotifications}
        formatNotificationCount={formatNotificationCount}
        currentUser={currentUser}
        onClose={() => setIsNavOpen(false)}
        onToggleCollapsed={() => setIsSidebarCollapsed((currentValue) => !currentValue)}
        onSignOut={handleSignOut}
        onTouchStart={handleSidebarTouchStart}
        onTouchMove={handleSidebarTouchMove}
        onTouchEnd={handleSidebarTouchEnd}
        onTouchCancel={handleSidebarTouchEnd}
      />
      </div>
      <div className={hasContextualSubmenu ? "erp-main has-workspace-tabs" : "erp-main"}>
        <ErpShellTopbar
          ref={topbarRef}
          className="erp-topbar"
          title={topbarLabel}
          offlineIndicator={<OfflineStatusBadge online={isOnline} />}
          leading={(
            <button
              className="nav-toggle"
              type="button"
              aria-label="Open navigation"
              aria-controls="erp-sidebar"
              aria-expanded={isNavOpen}
              onClick={() => setIsNavOpen(true)}
            >
              <HambergerMenu
                size={24}
                color="currentColor"
                variant="Linear"
                aria-hidden="true"
              />
            </button>
          )}
          actions={(
            <div className="erp-workspace-actions">
              <button className="erp-workspace-search" type="button"
                onClick={() => { setCommandQuery(""); setIsCommandOpen(true); }}
                aria-label="Search pages">
                <FiSearch aria-hidden="true" />
                <span>Search pages</span>
                <kbd>{SEARCH_SHORTCUT}</kbd>
              </button>
              <div className="erp-workspace-alerts">
                <button ref={notificationTriggerRef} className="erp-workspace-alerts__trigger" type="button"
                  onClick={() => setShowNotifications((current) => !current)}
                  aria-label={`Notifications, ${canReadIncidentNotifications && incidentUnreadCount !== null ? `${incidentUnreadCount} unread, ` : ""}${notificationCount} requiring attention`}
                  aria-expanded={showNotifications}
                  aria-controls={showNotifications ? "workspace-notification-centre" : undefined}>
                  <FiBell aria-hidden="true" />
                  {(canReadIncidentNotifications ? incidentUnreadCount : notificationCount) > 0 ? <span className="erp-workspace-alerts__count">{formatNotificationCount(canReadIncidentNotifications ? incidentUnreadCount : notificationCount)}</span> : notificationCount > 0 ? <span className="erp-workspace-alerts__attention-dot" aria-hidden="true" /> : null}
                </button>
                {showNotifications ? <NotificationCentre inbox={notificationInbox} showPageLink={canAccessPath(currentUser, "/notifications")}
                  onClose={closeNotifications} onNavigate={navigateNotification} triggerRef={notificationTriggerRef} /> : null}
              </div>
              <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            </div>
          )}
        />
        {hasContextualSubmenu ? (
          <nav ref={tabsRef} className="erp-workspace-tabs" aria-label={`${workspaceModule?.label || "Module"} page tabs`}>
            {workspaceSections.map((section, index) => {
              const active = isWorkspaceSectionActive(section, location.pathname, location.hash, index);
              const Icon = section.Icon;
              return (
                <Link key={section.anchor || section.to} to={getWorkspaceSectionLink(section, location.pathname)}
                  className={active ? "is-active" : ""} aria-current={active ? "location" : undefined}>
                  <Icon aria-hidden="true" />
                  <span>{section.label}</span>
                </Link>
              );
            })}
          </nav>
        ) : null}
        {isOffline ? (
          <div className="offline-banner" role="status" aria-live="polite">
            Offline mode. Showing cached content where available.
          </div>
        ) : null}
        <ErpPageContent className="erp-content">
          <div className="erp-page-body"><NotificationContext.Provider value={notificationInbox}>{children}</NotificationContext.Provider></div>
          <div className="ui-bottom-bar-shell erp-content-bottom-bar">
            <AppBottomBar />
          </div>
        </ErpPageContent>
      </div>
      </div>
      {isCommandOpen && (
        <div className="erp-command-overlay">
          <section className="erp-command-dialog" role="dialog" aria-modal="true" aria-labelledby="erp-command-heading">
            <div className="erp-command-dialog__search">
              <FiSearch aria-hidden="true" />
              <input type="search" ref={commandInputRef} value={commandQuery}
                placeholder="Search pages…" aria-label="Search pages"
                onChange={(event) => setCommandQuery(event.target.value)} />
              <button type="button" aria-label="Close search" onClick={() => setIsCommandOpen(false)}><FiX aria-hidden="true" /></button>
            </div>
            <h2 id="erp-command-heading">Go to</h2>
            <div className="erp-command-dialog__results">
              {commandItems.length ? commandItems.map((item) => (
                <button key={item.to} type="button" onClick={() => {
                  setIsCommandOpen(false);
                  setCommandQuery("");
                  navigate(item.to);
                }}>
                  <item.Icon size={18} color="currentColor" variant="Linear" aria-hidden="true" />
                  <span>{item.label}</span>
                  <FiArrowUpRight className="erp-command-dialog__arrow" aria-hidden="true" />
                </button>
              )) : <p>No matching pages.</p>}
            </div>
          </section>
        </div>
      )}
      <ErpMobileBottomNavFrame className="mobile-tabbar">
        {visibleMobileTabItems.map((item) => {
          const count = Number(navNotifications[item.path] || 0);
          const hasNotification = count > 0;
          const moduleBadges = Array.isArray(item.badges) ? item.badges : [];
          return (
            <Link
              key={item.key}
              to={item.to}
              className={[workspaceModule?.key === item.key ? "active" : "", item.enabled === false ? "is-disabled" : ""]
                .filter(Boolean)
                .join(" ")}
              aria-current={workspaceModule?.key === item.key ? "page" : undefined}
              data-module-key={item.key}
              data-module-group={item.group}
              data-module-status={item.status}
              data-module-state={item.state}
              data-module-visibility={item.visibility}
              data-module-status-label={item.statusLabel}
            >
              <span className="mobile-tabbar__icon-wrap">
                {React.createElement(item.Icon, {
                  size: 18,
                  variant: "Linear",
                  className: "mobile-tabbar__icon",
                })}
                {hasNotification ? (
                  <span className="mobile-tabbar__badge" aria-hidden="true">
                    {formatNotificationCount(count)}
                  </span>
                ) : null}
              </span>
              <span className="mobile-tabbar__label">
                <span>{item.label}</span>
                {moduleBadges.length > 0 ? (
                  <span className="mobile-tabbar__module-badges" aria-label="Module state">
                    {moduleBadges.map((badge) => (
                      <ErpStatusBadge key={badge.key} badge={badge} className="mobile-tabbar__module-badge" />
                    ))}
                  </span>
                ) : null}
              </span>
            </Link>
          );
        })}
      </ErpMobileBottomNavFrame>
    </div>
  );
};

const TitleManager = () => {
  const location = useLocation();

  useEffect(() => {
    document.title = getTitleForPath(location.pathname);
  }, [location.pathname]);

  return null;
};

const ScrollAnimationManager = () => {
  const location = useLocation();

  useScrollAnimations(location.pathname);

  return null;
};

const RouteBoundary = ({ children }) => {
  const location = useLocation();

  return <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>;
};

const ModuleScopeRoute = ({ currentUser, children }) => {
  const location = useLocation();
  if (!canAccessPath(currentUser, location.pathname)) {
    return <Navigate to={getDefaultPathForUser(currentUser)} replace />;
  }
  return children;
};

/** Sends an old address to its new page, keeping any query (such as an invoice) and hash. */
const LegacyRedirect = ({ to }) => {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} replace />;
};

const ModuleUnavailable = () => (
  <section className="page">
    <ERPNotice tone="info" title="This page is unavailable" message="This part of the system is turned off at the moment. Nothing has been deleted." />
  </section>
);

const ShellPage = ({ authReady, currentUser, children, theme, onToggleTheme }) => {
  const { pathname } = useLocation();
  const isOff = isModuleTurnedOff(currentUser, getModuleKeyForPath(pathname));
  return (
  <PrivateRoute authReady={authReady} currentUser={currentUser}>
    <ModuleScopeRoute currentUser={currentUser}>
      <RouteBoundary>
        <AppShell theme={theme} onToggleTheme={onToggleTheme} currentUser={currentUser}>
          <Suspense fallback={<RouteFallback embedded />}>
            {isOff ? <ModuleUnavailable /> : children}
          </Suspense>
        </AppShell>
      </RouteBoundary>
    </ModuleScopeRoute>
  </PrivateRoute>
  );
};

const DashboardLanding = ({ currentUser }) => {
  if (isRentOnlyUser(currentUser)) {
    return isModuleTurnedOff(currentUser, "rent") ? <ModuleUnavailable /> : <Rent />;
  }
  return <Dashboard />;
};

function App() {
  const [theme, setTheme] = useState(getInitialTheme);
  const [authReady, setAuthReady] = useState(false);
  const [, setCurrencyRateVersion] = useState(0);
  const auth = useAuthSnapshot();
  const currentUser = auth.user;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    hydrateDisplayCurrencyRate({ signal: controller.signal }).then((didUpdate) => {
      if (didUpdate && !controller.signal.aborted) {
        setCurrencyRateVersion((version) => version + 1);
      }
    });

    return () => controller.abort();
  }, []);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  useEffect(() => {
    let isActive = true;

    const bootstrapSession = async () => {
      try {
        await refreshAuthSession();
      } catch (error) {
        console.warn("Failed to validate stored session", error);
      } finally {
        if (isActive) {
          setAuthReady(true);
        }
      }
    };

    bootstrapSession();

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => addSessionInvalidListener(() => {
    clearAuthStore();
    setAuthReady(true);
  }), []);

  return (
    <Router>
      <AppUpdateNotice
        appName="Dev ERP"
        mode="prompt"
        enabled={import.meta.env.PROD || import.meta.env.VITE_ENABLE_APP_UPDATE_NOTICE === "true"}
      />
      <TitleManager />
      <ScrollAnimationManager />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
        <Route
          path="/login"
          element={
            <RouteBoundary>
              <Login theme={theme} onToggleTheme={handleToggleTheme} />
            </RouteBoundary>
          }
        />
        <Route
          path="/setup-account"
          element={
            <RouteBoundary>
              <SetupAccount />
            </RouteBoundary>
          }
        />
        <Route
          path="/book/:orgSlug?"
          element={
            <RouteBoundary>
              <PublicBooking />
            </RouteBoundary>
          }
        />
        <Route
          path="/invoice/view/:token"
          element={
            <RouteBoundary>
              <InvoiceView />
            </RouteBoundary>
          }
        />
        <Route
          path="/proposal/view/:token"
          element={
            <RouteBoundary>
              <ProposalClientView />
            </RouteBoundary>
          }
        />
        <Route
          path="/proposal/interactive/:token"
          element={
            <RouteBoundary>
              <InteractiveProposalClient />
            </RouteBoundary>
          }
        />
        <Route
          path="/error"
          element={
            <RouteBoundary>
              <ErrorPage />
            </RouteBoundary>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <DashboardLanding currentUser={currentUser} />
            </ShellPage>
          }
        />
        <Route
          path="/projects"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Projects />
            </ShellPage>
          }
        />
        <Route
          path="/projects/:projectId"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Projects />
            </ShellPage>
          }
        />
        <Route
          path="/rent"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Rent />
            </ShellPage>
          }
        />
        <Route
          path="/appointments"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Bookings />
            </ShellPage>
          }
        />
        <Route
          path="/settings/organisations"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Organizations />
            </ShellPage>
          }
        />
        <Route
          path="/profile"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Profile />
            </ShellPage>
          }
        />
        <Route
          path="/settings/users"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <UserControl />
            </ShellPage>
          }
        />
        <Route
          path="/system-health"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <SystemHealth />
            </ShellPage>
          }
        />
        <Route
          path="/notifications"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Notifications />
            </ShellPage>
          }
        />
        <Route
          path="/settings/notifications"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Reports />
            </ShellPage>
          }
        />
        <Route
          path="/proposals"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <StructuredProposalWorkspace />
            </ShellPage>
          }
        />
        <Route
          path="/proposals/new"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <StructuredProposalWorkspace />
            </ShellPage>
          }
        />
        <Route
          path="/proposals/catalogue"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <StructuredProposalWorkspace />
            </ShellPage>
          }
        />
        <Route
          path="/proposals/:proposalId/edit"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <StructuredProposalWorkspace />
            </ShellPage>
          }
        />
        <Route
          path="/proposals/:proposalId/preview"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Proposals />
            </ShellPage>
          }
        />
        <Route
          path="/clients/enquiries"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <FaakoOnboarding />
            </ShellPage>
          }
        />
        <Route
          path="/finance"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Accounting />
            </ShellPage>
          }
        />
        <Route
          path="/finance/payments"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <FinancePayments />
            </ShellPage>
          }
        />
        <Route
          path="/finance/expenses"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Accounting key="expenses" view="expenses" />
            </ShellPage>
          }
        />
        <Route
          path="/finance/transactions"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Accounting key="transactions" view="transactions" />
            </ShellPage>
          }
        />
        <Route
          path="/finance/reports"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <FinanceReports />
            </ShellPage>
          }
        />
        <Route
          path="/finance/invoices"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Invoicing />
            </ShellPage>
          }
        />
        <Route
          path="/portfolio"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <PortfolioOverview />
            </ShellPage>
          }
        />
        <Route
          path="/portfolio/profile"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <PortfolioProfile />
            </ShellPage>
          }
        />
        <Route
          path="/portfolio/experience"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <PortfolioExperience />
            </ShellPage>
          }
        />
        <Route
          path="/portfolio/projects"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <PortfolioProjects />
            </ShellPage>
          }
        />
        <Route
          path="/portfolio/articles"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <PortfolioArticles />
            </ShellPage>
          }
        />
        <Route
          path="/portfolio/media"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <PortfolioMedia />
            </ShellPage>
          }
        />
        <Route
          path="/clients"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Clients />
            </ShellPage>
          }
        />
        <Route
          path="/clients/match"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <ClientMatches />
            </ShellPage>
          }
        />
        <Route
          path="/clients/:clientId"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <ClientDetail />
            </ShellPage>
          }
        />
        {DEV_ERP_LEGACY_ROUTES.map(({ from, to }) => (
          <Route key={from} path={from} element={<LegacyRedirect to={to} />} />
        ))}
        <Route path="/productivity" element={<Navigate to="/dashboard" replace />} />
        <Route
          path="/settings"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <Settings />
            </ShellPage>
          }
        />
        <Route
          path="/settings/organisation"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <ProfileSettings page="organisation" />
            </ShellPage>
          }
        />
        <Route
          path="/settings/finance"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <ProfileSettings page="finance" />
            </ShellPage>
          }
        />
        <Route
          path="/settings/appointments"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <AppointmentSettings />
            </ShellPage>
          }
        />
        <Route
          path="/settings/integrations"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <IntegrationSettings />
            </ShellPage>
          }
        />
        <Route
          path="/settings/modules"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <ModuleSettings />
            </ShellPage>
          }
        />
        <Route
          path="/audit-logs"
          element={
            <ShellPage authReady={authReady} currentUser={currentUser} theme={theme} onToggleTheme={handleToggleTheme}>
              <AuditLogs />
            </ShellPage>
          }
        />
        <Route path="/" element={<Navigate to="/dashboard" />} />
        <Route
          path="*"
          element={
            <RouteBoundary>
              <ErrorPage
                code="404"
                title="Page not found."
                message="The page you requested does not exist or may have moved."
              />
            </RouteBoundary>
          }
        />
        </Routes>
      </Suspense>
    </Router>
  );
}

export default App;
