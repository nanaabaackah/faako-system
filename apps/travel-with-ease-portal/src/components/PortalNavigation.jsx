import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ERPDrawer, ErpMobileBottomNavFrame, ErpNavSidebar, useSidebarCollapsedState } from "@faako/ui";
import { getPortalModules, portalGroupFor, portalGroupLabels } from "../lib/portalModules.js";
import NavigationIcon from "./NavigationIcon.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import PortalSearch from "./PortalSearch.jsx";
import logo from "../../../travel-with-ease-web/public/brand/Primary gold.webp";
import brandMark from "../../../travel-with-ease-web/public/brand/navy symbol.webp";
import "../styles/navigation.css";
import packageManifest from "../../package.json";

const { version } = packageManifest;

const releaseLabel = version === "0.0.0" ? "Pre-release" : `v${version}`;
const roleLabel = role => role === "platform_admin" ? "Superadmin" : String(role || "staff").replaceAll("_", " ");

const mobileShortcutIds = [
  "overview",
  "enquiries",
  "plans",
  "content",
  "settings",
];
export default function PortalNavigation({
  navigation,
  section,
  contentPage = "home",
  navigate,
  session,
  api,
  onSignOut = () => {},
}) {
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const changeSearchOpen = useCallback(value => {
    if (value) setOpen(false);
    setSearchOpen(value);
  }, []);
  const [collapsed, setCollapsed] = useSidebarCollapsedState({ storageKey: "twe.sidebar.collapsed" });
  const menu = useRef(null);
  const identity = session
    ? `${session.user.reference}:${session.user.role}:${session.user.permissions?.join(",")}`
    : "";
  useEffect(() => {
    setOpen(false);
    setSearchOpen(false);
  }, [identity]);
  useEffect(() => {
    const media = matchMedia("(min-width:901px)");
    const close = () => {
      if (media.matches) setOpen(false);
    };
    media.addEventListener("change", close);
    return () => media.removeEventListener("change", close);
  }, []);
  useEffect(() => {
    if (!open) return;
    const nodes = [
      ...document.querySelectorAll(
        ".portal-shell > .ui-page-shell,.portal-sidebar,.twe-faako-sidebar,.twe-bottom-nav",
      ),
    ];
    const previous = nodes.map((node) => node.inert);
    nodes.forEach((node) => {
      node.inert = true;
    });
    return () => {
      nodes.forEach((node, index) => {
        node.inert = previous[index];
      });
    };
  }, [open]);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => menu.current?.focus());
  };
  const choose = (id) => {
    if (navigate(id) && open) close();
  };
  const button = ([id, label], mobile = false) => (
    <button
      key={id}
      type="button"
      className={mobile ? "twe-bottom-nav__tab" : undefined}
      aria-current={section === id || (id === "content" && section === "appearance") ? "page" : undefined}
      aria-label={label}
      onClick={() => choose(id)}
    >
      <NavigationIcon name={id} />
      <span>{label}</span>
    </button>
  );
  const shortcuts = mobileShortcutIds
    .map((id) => navigation.find((item) => item[0] === id))
    .filter(Boolean);
  const modules = getPortalModules(navigation);
  const drawerItems = navigation.filter(([id]) => id !== "appearance" || !navigation.some(([key]) => key === "content"));
  const activeModule = modules.find(module => module.children.some(child => child.id === section));
  const account = navigation.find(([id]) => id === "settings");
  const goModule = path => {
    const module = modules.find(item => item.path === path);
    if (!module) return;
    if (module.id === activeModule?.id && module.children.length > 1) {
      if (collapsed) setCollapsed(false);
      return;
    }
    if (navigate(module.children[0].id, module.children[0].page ? { page: module.children[0].page } : {}) && collapsed && module.children.length > 1) setCollapsed(false);
  };
  return (
    <>
      {session && (
        <ErpNavSidebar
          className="twe-faako-sidebar"
          brand={{ name: "Travel With Ease", sidebarMarkUrl: brandMark, homePath: "/overview" }}
          items={modules}
          groupLabels={portalGroupLabels}
          currentPath={activeModule?.path || "/account"}
          fallbackPath="/overview"
          navLabel="Staff navigation"
          searchPlaceholder="Search workspace…"
          searchLabel="Search records, pages and settings"
          onSearch={() => changeSearchOpen(true)}
          hideBrandEyebrow
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed(value => !value)}
          onNavigate={goModule}
          renderIcon={name => <NavigationIcon name={name} />}
          renderContext={item => item.children.length > 1 && (
            <div className="twe-context-nav" role="group" aria-label={item.label + " sections"}>
              {item.children.map(child => (
                <button type="button" key={child.page || child.id} aria-current={section === child.id && (!child.page || contentPage === child.page) ? "page" : undefined}
                  onClick={() => navigate(child.id, child.page ? { page: child.page } : {})}>
                  <NavigationIcon name={child.page || child.id}/><span>{child.label}</span>
                </button>
              ))}
            </div>
          )}
          footer={<div className="twe-sidebar-footer">
            {account && <button type="button" className="twe-sidebar-account"
              aria-label={`My profile, ${session.user.displayName}`} title={collapsed ? session.user.displayName : undefined}
              aria-current={section === "settings" ? "page" : undefined}
              onClick={() => navigate("settings")}>
              <ProfileAvatar user={session.user} size="small"/>
              <span className="twe-sidebar-identity"><strong>{session.user.displayName}</strong><small>{roleLabel(session.user.role)}</small></span>
            </button>}
            <button type="button" className="twe-sidebar-account" aria-label="Sign out"
              title={collapsed ? "Sign out" : undefined} onClick={onSignOut}>
              <NavigationIcon name="logout"/><span>Sign out</span>
            </button>
            <small className="twe-release-label" title={releaseLabel}>{collapsed ? (version === "0.0.0" ? "Pre" : `v${version.split(".")[0]}`) : releaseLabel}</small>
          </div>}
        />
      )}
      <aside className={`portal-sidebar twe-mobile-sidebar${session ? " has-session" : ""}`}>
        <div className="portal-brand">
          <img src={logo} alt="Travel With Ease" width="184" height="72" />
          {session && (
            <span className="twe-mobile-header-actions">
            <button type="button" className="twe-global-search-trigger"
              aria-haspopup="dialog" aria-label="Search records, pages and settings"
              onClick={() => changeSearchOpen(true)}>
              <NavigationIcon name="search"/>
            </button>
            <button
              ref={menu}
              type="button"
              className="portal-menu-button"
              aria-expanded={open}
              aria-label="Menu"
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
            >
              <NavigationIcon name="menu" />
            </button>
            </span>
          )}
        </div>
      </aside>
      <ERPDrawer
        open={open && Boolean(session)}
        side="left"
        title="Travel With Ease menu"
        onClose={close}
        closeOnBackdrop
        className="twe-menu-drawer"
      >
        {session && <div className="twe-drawer-identity">
          <ProfileAvatar user={session.user}/><span><strong>{session.user.displayName}</strong><small>{roleLabel(session.user.role)}</small></span>
        </div>}
        <nav aria-label="All workspace modules">
          {Object.entries(portalGroupLabels).map(([group, heading]) => {
            const items = drawerItems.filter(([id]) => portalGroupFor(id) === group);
            return items.length > 0 && <Fragment key={group}>
              <p className="twe-menu-group" aria-hidden="true">{heading}</p>
              <div role="group" aria-label={heading}>{items.map(item => button(item))}</div>
            </Fragment>;
          })}
          {drawerItems.filter(([id]) => !portalGroupFor(id)).map(item => button(item))}
          <button type="button" onClick={() => { close(); onSignOut(); }}>
            <NavigationIcon name="logout"/><span>Sign out</span>
          </button>
        </nav>
        <small className="twe-release-label">{releaseLabel}</small>

      </ERPDrawer>
      {session && <PortalSearch key={identity} api={api} navigate={navigate} userReference={session.user.reference}
        open={searchOpen} onOpenChange={changeSearchOpen}/>}
      {session && (
        <ErpMobileBottomNavFrame
          className="twe-bottom-nav"
          ariaLabel="Workspace shortcuts"
        >
          {shortcuts.map(([id, label]) =>
            button([id, id === "overview" ? "Home" : label], true),
          )}
        </ErpMobileBottomNavFrame>
      )}
    </>
  );
}
