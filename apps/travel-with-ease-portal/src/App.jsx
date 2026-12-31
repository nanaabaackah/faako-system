import Button from "./components/ActionButton.jsx";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBrowserApiClient } from "@faako/api-client/browser";
import {
  InlineNotice,
  Checkbox,
  PageHeader,
  PageShell,
  ErpShellTopbar,
  UiSystemProvider,
  AnimatedLoadingState,
  ERPConfirmDialog,
  AppUpdateNotice,
  AppBottomBar,
} from "@faako/ui";
import LoadBoundary from "./components/LoadBoundary.jsx";
import "@faako/ui/twe-feedback.css";
import appSystem from "../appSystem.js";
import { createSessionLoader, checkCurrentSession } from "./lib/session.js";
import { uploadWithProgress } from "./lib/upload.js";
import PortalNavigation from './components/PortalNavigation.jsx';
import ProfileAvatar from './components/ProfileAvatar.jsx';
import Activation from "./components/Activation.jsx";
import Invitations from "./components/LazyInvitations.jsx";
import { ADMIN_PREFERENCES_CHANGE_EVENT, readAdminPreferences } from "@faako/theme/adminPreferences";
import { applyPortalPreferences } from "./lib/admin-theme.js";
import { isTripFilter } from "./lib/tripLifecycle.js";

// Operational modules are loaded only after authorisation and navigation.
// This keeps the sign-in and shell path small without changing permissions.
const WebsiteContent = lazy(() => import("./components/WebsiteContent.jsx"));
const MediaLibrary = lazy(() => import("./components/MediaLibrary.jsx"));
const EmailTemplates = lazy(() => import("./components/EmailTemplates.jsx"));
const IntakeFormEditor = lazy(() => import("./components/IntakeFormEditor.jsx"));
const SystemAdministration = lazy(() => import("./components/SystemAdministration.jsx"));
const StaffAccess = lazy(() => import("./components/StaffAccess.jsx"));
const Enquiries = lazy(() => import("./components/Enquiries.jsx"));
const Dashboard = lazy(() => import("./components/Dashboard.jsx"));
const ActivityView = lazy(() => import("./components/ActivityView.jsx"));
const DataRetention = lazy(() => import("./components/DataRetention.jsx"));
const TutorialWorkspace = lazy(() => import("./components/TutorialWorkspace.jsx"));
const AccountSettings = lazy(() => import("./components/AccountSettings.jsx"));
const TravelPlans = lazy(() => import("./components/TravelPlans.jsx"));
const FeedbackReviews = lazy(() => import("./components/FeedbackReviews.jsx"));

// Staff authentication is same-origin in both Vite development and hosted mode.
// Never embed an API origin that bypasses the Access-aware portal server.
const baseUrl = "";
const baseApi = createBrowserApiClient({ baseUrl, credentials: "include" });
const loadSession = createSessionLoader(baseApi);

function StaffWorkspace() {
  const [pendingWrites, setPendingWrites] = useState(0);
  const [editorBusy, setEditorBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const sessionGuard = useRef("active");
  const checkSessionRef = useRef(null);
  const deepLinkHandled = useRef(false);
  const [sessionStatus, setSessionStatus] = useState("active");
  const updateSessionStatus = useCallback(status => {
    // A different identity or CSRF token must never gain access to retained edits.
    if (sessionGuard.current === "changed" && status !== "reset") return;
    const next = status === "reset" ? "active" : status;
    sessionGuard.current = next;
    setSessionStatus(next);
  }, []);
  // Module-specific notices already show precise success and error outcomes.
  const api = useMemo(() => {
    const mutate = async (method, ...args) => {
      if (String(args[0]).startsWith("/api/agent/") && sessionGuard.current !== "active") throw new Error("Check your session before saving. Your edits are retained.");
      const options = { ...args[1] };
      delete options.silent;
      setPendingWrites(count => count + 1);
      try { return await baseApi[method](args[0], options); }
      catch (error) {
        if (error.status === 401 && String(args[0]).startsWith("/api/agent/")) updateSessionStatus("expired");
        throw error;
      }
      finally { setPendingWrites(count => count - 1); }
    };
    return {
      ...baseApi,
      get: async (...args) => {
        try { return await baseApi.get(...args); }
        catch (error) {
          if (String(args[0]).startsWith("/api/agent/") && error.status === 401) updateSessionStatus("expired");
          throw error;
        }
      },
      post: (...args) => mutate("post", ...args),
      patch: (...args) => mutate("patch", ...args),
      upload: async (path, options) => {
        if (String(path).startsWith("/api/agent/") && sessionGuard.current !== "active") throw new Error("Check your session before saving. Your edits are retained.");
        setPendingWrites(count => count + 1);
        try { return await uploadWithProgress(path, options); }
        catch (error) {
          if (error.status === 401 && String(path).startsWith("/api/agent/")) updateSessionStatus("expired");
          throw error;
        }
        finally { setPendingWrites(count => count - 1); }
      },
    };
  }, [updateSessionStatus]);
  const [session, setSession] = useState(null);
  const [activation, setActivation] = useState(null);
  const [section, setSection] = useState("overview");
  const [destination, setDestination] = useState({});
  const [activeContentPage, setActiveContentPage] = useState("home");
  const lastWebsitePage = useRef("home");
  const contentPageChanged = useCallback(page => {
    setActiveContentPage(page);
    if (page !== "site-appearance") lastWebsitePage.current = page;
    setSection(page === "site-appearance" ? "appearance" : "content");
  }, []);
  const [navigationRevision, setNavigationRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [remember, setRemember] = useState(false);
  const [accountFlow, setAccountFlow] = useState("login");
  const [accountLinks, setAccountLinks] = useState({});
  const [pendingExit, setPendingExit] = useState(null);
  const [state, setState] = useState({
    loading: true,
    configured: false,
    error: "",
  });
  useEffect(() => {
    const userId = session?.user?.reference;
    const mediaQuery = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : undefined;
    const sync = () => {
      const preferences = readAdminPreferences(userId);
      applyPortalPreferences(userId, session?.user?.appearance
        ? { ...preferences, theme: session.user.appearance }
        : preferences);
    };
    const changed = event => {
      if (String(event?.detail?.userId || "guest") === String(userId || "guest")) {
        applyPortalPreferences(userId, event.detail.preferences);
      }
    };
    sync();
    mediaQuery?.addEventListener?.("change", sync);
    window.addEventListener(ADMIN_PREFERENCES_CHANGE_EVENT, changed);
    return () => {
      mediaQuery?.removeEventListener?.("change", sync);
      window.removeEventListener(ADMIN_PREFERENCES_CHANGE_EVENT, changed);
    };
  }, [session?.user?.reference, session?.user?.appearance]);
  const openDestination = (next, options = {}) => {
    if (next === "content" && options.page === "site-appearance") next = "appearance";
    if (next === "content" || next === "appearance") {
      const page = next === "appearance" ? "site-appearance" : options.page || "home";
      options = { ...options, page };
      setActiveContentPage(page);
      if (next === "content") lastWebsitePage.current = page;
    }
    setDestination(options);
    setSection(next);
    setNavigationRevision(value => value + 1);
  };
  const navigate = (next, options = {}) => {
    if (!dirty) {
      setDirty(false);
      openDestination(next, options);
      return true;
    }
    setPendingExit({ kind: "navigate", next, options });
    return false;
  };
  const load = useCallback(async () => {
    let configured = false;
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      const status = await api.get("/api/auth/status", {
        responseMode: "data",
      });
      if (typeof status?.configured !== "boolean")
        throw new Error("The sign-in service returned an incomplete response.");
      configured = status.configured;
      // Only accept HTTPS provider links; never render executable URL schemes.
      const safeLink = (value) => {
        try {
          const url = new URL(value);
          return url.protocol === "https:" && !url.username && !url.password
            ? url.href
            : null;
        } catch {
          return null;
        }
      };
      setAccountLinks({
        recovery: safeLink(status.recoveryUrl),
        registration: safeLink(status.registrationUrl),
        mode: status.mode,
      });
      let activeSession = null;
      setActivation(null);
      if (status.configured && status.mode === "cloudflare_access") {
        const account = await baseApi.get("/api/auth/activation", {
          responseMode: "data",
        });
        setActivation(account);
        if (account.status !== "active") {
          setActivation(account);
          setSession(null);
          setState({ loading: false, configured: true, error: "" });
          return;
        }
      }
      if (status.configured) {
        activeSession = await loadSession(status.mode);
        if (
          activeSession &&
          (!activeSession.user || typeof activeSession.csrfToken !== "string")
        )
          throw new Error("The session response was incomplete.");
      }
      setSession(activeSession);
      updateSessionStatus("reset");
      setState({ loading: false, configured: status.configured, error: "" });
    } catch (error) {
      setSession(null);
      setState({ loading: false, configured, error: error.message });
    }
  }, [api, updateSessionStatus]);
  useEffect(() => {
    sessionStorage.removeItem("twe-agent-token");
    load();
  }, [load]);

  useEffect(() => {
    if (!session || deepLinkHandled.current) return;
    deepLinkHandled.current = true;
    const parameters = new URLSearchParams(window.location.search);
    const enquiryId = parameters.get("enquiryId");
    if (parameters.get("section") === "enquiries" &&
      session.user.permissions?.includes("enquiries.read") &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(enquiryId || "")) {
      setDestination({ enquiryId });
      setSection("enquiries");
      setNavigationRevision(value => value + 1);
    }
    if (["plans","packs"].includes(parameters.get("section")) && session.user.permissions?.includes("plans.read")) {
      const planReference = parameters.get("plan");
      // Owner closeout summaries link to the Trips tab with one lifecycle chosen.
      const lifecycle = parameters.get("lifecycle");
      if (/^TP-[A-F0-9]{12}$/.test(planReference || "")) setDestination({ planReference });
      else if (lifecycle && isTripFilter(lifecycle)) setDestination({ lifecycle });
      setSection(parameters.get("section"));
      setNavigationRevision(value => value + 1);
    }
    // Staff feedback alerts link to one feedback record.
    if (parameters.get("section") === "feedback" && session.user.permissions?.includes("feedback.read")) {
      const feedbackId = parameters.get("feedback");
      setDestination(/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(feedbackId || "") ? { feedbackId } : {});
      setSection("feedback");
      setNavigationRevision(value => value + 1);
    }
    if (parameters.has("section") || parameters.has("enquiryId")) {
      window.history.replaceState({}, "", window.location.pathname + window.location.hash);
    }
  }, [session]);

  // Recheck on return without resetting the workspace or discarding edits.
  // No automatic sign-in exchange: explicit logout/revocation remains final.
  useEffect(() => {
    if (!session || accountLinks.mode !== "cloudflare_access") return;
    let disposed = false;
    let pending = false;
    let lastCheck = 0;
    const check = async (manual = false) => {
      if (disposed || pending || sessionGuard.current === "changed" || document.visibilityState !== "visible" || (!manual && Date.now() - lastCheck < 15000)) return;
      pending = true;
      lastCheck = Date.now();
      try {
        const result = await checkCurrentSession(baseApi, session);
        if (!disposed) updateSessionStatus(result.status);
      } finally { pending = false; }
    };
    const foreground = () => { void check(); };
    checkSessionRef.current = () => check(true);
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("pageshow", foreground);
    window.addEventListener("focus", foreground);
    window.addEventListener("online", foreground);
    const interval = window.setInterval(foreground, 60_000);
    return () => {
      disposed = true;
      checkSessionRef.current = null;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", foreground);
      window.removeEventListener("pageshow", foreground);
      window.removeEventListener("focus", foreground);
      window.removeEventListener("online", foreground);
    };
  }, [session, accountLinks.mode, updateSessionStatus]);

  useEffect(() => {
    if (!dirty && !editorBusy && pendingWrites === 0) return;
    const protect = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty, editorBusy, pendingWrites]);

  async function logout(all = false, discardConfirmed = false) {
    if (dirty && !discardConfirmed) { setPendingExit({ kind: "logout", all }); return; }
    if (loggingOut || pendingWrites > 0) return;
    setLoggingOut(true);
    setState((current) => ({ ...current, error: "" }));
    try {
      await api.post(all ? "/api/auth/logout-all" : "/api/auth/logout", {
        responseMode: "data",
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      setSession(null);
      setDirty(false);
      updateSessionStatus("reset");
      setState({ loading: false, configured: true, error: "" });
      if (accountLinks.mode === "cloudflare_access")
        window.location.assign("/cdn-cgi/access/logout");
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: error.message,
      }));
    } finally { setLoggingOut(false); }
  }

  const navigation = [
    ["overview", "Overview", true],
    ["settings", "Account", Boolean(session)],
    [
      "enquiries",
      "Enquiries",
      session?.user.permissions?.includes("enquiries.read"),
    ],
    ["plans", "Proposals", session?.user.permissions?.includes("plans.read")],
    ["packs", "Travel Packs", session?.user.permissions?.includes("plans.read")],
    ["feedback", "Feedback & Reviews", session?.user.permissions?.includes("feedback.read")],
    ["content", "Content", session?.user.permissions?.includes("content.read")],
    ["appearance", "Brand & Assets", session?.user.permissions?.includes("content.read")],
    ["media", "Media", session?.user.permissions?.includes("media.read")],
    ["templates", "Templates", session?.user.permissions?.includes("templates.draft")],
    ["forms", "Enquiry forms", session?.user.permissions?.includes("content.write")],
    ["questionnaire", "Detailed questionnaire", session?.user.permissions?.includes("content.write")],
    ["staff", "Staff", session?.user.permissions?.includes("staff.manage")],
    ['activity','Activity',session?.user.permissions?.includes('audit.business.read')],
    [
      "system",
      "System",
      session?.user.role === "platform_admin" &&
        session?.user.permissions?.includes("system.read"),
    ],
  ].filter(([, , visible]) => visible);
  // Media and staff forms contain transient files or invitation details that
  // are not represented by the editorial draft state. Finish there first.
  const transientWorkspace = section === "media" || section === "staff" ||
    (section === "overview" && activation?.canIssueOwner);
  const refreshBlocked = loggingOut || sessionStatus !== "active" || dirty || editorBusy || pendingWrites > 0 || state.loading || Boolean(pendingExit) || transientWorkspace;
  return (
    <div className="portal-shell">
      <PortalNavigation navigation={navigation} section={section} contentPage={activeContentPage} navigate={navigate} session={session} api={api} onSignOut={() => logout(false)}/>
      <PageShell>
        {session ? (
          <ErpShellTopbar className="session-toolbar twe-workspace-topbar" aria-label="Your session"
            title={<h1>{section === "overview" ? "Dashboard" : {
              settings: "Account settings", enquiries: "Enquiries", plans: "Travel Plans", packs: "Travel Plans", content: "Content",
              appearance: "Brand & Assets", media: "Media library", templates: "Email templates", feedback: "Feedback & Reviews",
              forms: "Enquiry forms", questionnaire: "Detailed questionnaire", staff: "Staff access",
              activity: "Workspace activity", system: "System administration",
            }[section]}</h1>}
            actions={<>
              <button type="button" className="twe-topbar-identity" onClick={() => navigate("settings")} aria-label={`Open profile for ${session.user.displayName}`}>
                <ProfileAvatar user={session.user} size="small"/>
                <span><strong>{session.user.displayName}</strong><small>{session.user.role === "platform_admin" ? "Superadmin" : session.user.role.replaceAll("_", " ")}</small></span>
              </button>
            </>}
          />
        ) : <PageHeader title="Staff sign-in" />}
        {state.error && (
          <InlineNotice
            tone="danger"
            title="Request unsuccessful"
            message={state.error}
          />
        )}
        {session && sessionStatus !== "active" && <div className="session-recovery">
          <InlineNotice tone="warning"
            title={sessionStatus === "changed" ? "Session changed" : sessionStatus === "unavailable" ? "Session check unavailable" : "Session expired"}
            message={sessionStatus === "changed" ? "Reload to use the new session. Unsaved edits cannot be transferred to another session." : "Your work remains in this tab. Check your session before continuing."} />
          {sessionStatus !== "changed" && <Button type="button" variant="ghost" onClick={() => checkSessionRef.current?.()}>Check session</Button>}
        </div>} 
        {state.loading ? (
          <AnimatedLoadingState layout="detail" count={3} title="Signing you in…" />
        ) : session ? null : activation && activation.status !== "active" ? (
          <Activation status={activation} api={baseApi} onActivated={load}
            onSwitchAccount={() => window.location.assign("/cdn-cgi/access/logout")} />
        ) : state.configured && accountLinks.mode === "cloudflare_access" ? (
          <section
            className="signin-panel"
            aria-labelledby="access-signin-heading"
          >
            <h2 id="access-signin-heading">Welcome to Travel With Ease</h2>
            <p>Sign in with your approved work account.</p>
            {state.error && <Button type="button" onClick={load}>Retry session</Button>}
            <a className="signin-link" href="/cdn-cgi/access/logout">
              Sign in again securely
            </a>
            <p>Need access? Contact your workspace owner.</p>
          </section>
        ) : state.configured ? (
          <section className="signin-panel" aria-labelledby="signin-heading">
            <h2 id="signin-heading">Use your staff identity</h2>
            <p>Sign in with your work account.</p>
            <form action={baseUrl + "/api/auth/login"} method="get">
              <Checkbox name="remember" value="1" checked={remember}
                onChange={event => setRemember(event.target.checked)}
                aria-describedby="remember-help" label="Remember me on this device"/>
              <p id="remember-help">
                Stay signed in on this device for up to one hour. Not for shared devices.
              </p>
              <Button type="submit">Sign in securely</Button>
            </form>
          </section>
        ) : (
          <section className="signin-panel" aria-labelledby="setup-heading">
            <h2 id="setup-heading">Staff sign-in is not configured</h2>
            <p>
              Staff sign-in is unavailable. Contact your administrator.
            </p>
          </section>
        )}
        {!state.loading &&
          !session &&
          accountLinks.mode !== "cloudflare_access" && (
            <section className="signin-panel" aria-label="Account help">
              <Button
                type="button"
                aria-expanded={accountFlow === "recovery"}
                onClick={() => setAccountFlow("recovery")}
              >
                Forgot password?
              </Button>
              <Button
                type="button"
                aria-expanded={accountFlow === "registration"}
                onClick={() => setAccountFlow("registration")}
              >
                Create account
              </Button>
              {accountFlow !== "login" && (
                <div role="status">
                  <h2>
                    {accountFlow === "recovery"
                      ? "Recover your account"
                      : "Create a staff account"}
                  </h2>
                  <p>
                    {accountFlow === "recovery"
                      ? "Recover your account through your work sign-in provider."
                      : "Ask your workspace owner for an invitation."}
                  </p>
                  {state.configured && accountLinks[accountFlow] ? (
                    <a
                      className="signin-link"
                      href={accountLinks[accountFlow]}
                      rel="noreferrer"
                    >
                      {accountFlow === "recovery"
                        ? "Continue to password recovery"
                        : "Continue to account creation"}
                    </a>
                  ) : (
                    <p>
                      {accountFlow === "recovery"
                        ? "Password recovery is unavailable. Contact your workspace owner."
                        : "Account creation is unavailable. Ask your workspace owner for an invitation."}
                    </p>
                  )}
                  <Button type="button" onClick={() => setAccountFlow("login")}>
                    Back to sign-in
                  </Button>
                </div>
              )}
            </section>
          )}
        <LoadBoundary resetKey={`${section}-${navigationRevision}`}><Suspense fallback={<AnimatedLoadingState layout="detail" count={4} title="Loading workspace" message="Preparing this section…" />}>
        <div data-tour={section} inert={session && sessionStatus !== "active" ? true : undefined} hidden={sessionStatus === "changed"}>
          {!state.loading &&
            session &&
            activation?.canIssueOwner &&
            section === "overview" && <Invitations api={api} installer />}
          {!state.loading && session && section === "settings" && (
            <AccountSettings key={`settings-${navigationRevision}`}
              api={api}
              session={session}
              initialPane={destination.pane}
              onSessionUpdate={setSession}
              onLogout={logout}
              onHandoverCompleted={() => {
                setSession(null);
                window.location.assign("/cdn-cgi/access/logout");
              }}
            />
          )}
          {!state.loading && session?.user.permissions?.includes("content.read") &&
            ["content", "appearance"].includes(section) && (
              <>
                <nav className="twe-mobile-content-tabs" aria-label="Content workspace">
                  <Button type="button" icon={null} variant="ghost" aria-current={section === "content" ? "page" : undefined}
                    onClick={() => { if (section !== "content") navigate("content", { page: lastWebsitePage.current }); }}>Website Content</Button>
                  <Button type="button" icon={null} variant="ghost" aria-current={section === "appearance" ? "page" : undefined}
                    onClick={() => { if (section !== "appearance") navigate("appearance"); }}>Brand &amp; Assets</Button>
                </nav>
                <WebsiteContent
                  key={`content-${navigationRevision}`}
                  initialPage={destination.page || (section === "appearance" ? "site-appearance" : "home")}
                  initialView={destination.view}
                  api={api}
                  session={session}
                  onPageChange={contentPageChanged}
                  onDirtyChange={setDirty}
                  onRefreshBlockedChange={setEditorBusy}
                />
              </>
            )}
          {!state.loading && session && section === "overview" && (
            <Dashboard
              api={api}
              session={session}
              onNavigate={navigate}
            />
          )}
          {!state.loading &&
            session?.user.permissions?.includes("media.read") &&
            section === "media" && <MediaLibrary key={`media-${navigationRevision}`} api={api} session={session} initialMediaId={destination.mediaId} initialMediaTitle={destination.mediaTitle} />}
          {!state.loading &&
            session?.user.permissions?.includes("enquiries.read") &&
            section === "enquiries" && (
              <Enquiries key={`enquiries-${navigationRevision}`} api={api} session={session} initialStatus={destination.status} initialEnquiryId={destination.enquiryId} onCreateProposal={(id, group) => navigate(group ? "plans" : "packs", { createFromEnquiryId: id })} onRefreshBlockedChange={setEditorBusy} />
            )}
          {!state.loading && session?.user.permissions?.includes("plans.read") && ["plans", "packs"].includes(section) && (
            <TravelPlans key={`plans-${section}-${navigationRevision}`} api={api} session={session} initialView={section === "packs" ? "packs" : "proposals"} initialStatus={destination.status} initialLifecycle={destination.lifecycle} initialReference={destination.planReference} initialEnquiryId={destination.createFromEnquiryId} onDirtyChange={setDirty} onRefreshBlockedChange={setEditorBusy}/>
          )}
          {!state.loading && session?.user.permissions?.includes("feedback.read") && section === "feedback" && (
            <FeedbackReviews key={`feedback-${navigationRevision}`} api={api} session={session} initialView={destination.view} initialFeedbackId={destination.feedbackId} />
          )}
          {!state.loading && session?.user.permissions?.includes("templates.draft") && section === "templates" && (
            <EmailTemplates key={`templates-${navigationRevision}`} api={api} session={session} initialWorkspace={destination.view} initialEmailStatus={destination.status} onDirtyChange={setDirty} onRefreshBlockedChange={setEditorBusy} />
          )}
          {!state.loading && session?.user.permissions?.includes("content.write") && ["forms", "questionnaire"].includes(section) && (
            <IntakeFormEditor key={section} detailed={section === "questionnaire"} api={api} session={session} onDirtyChange={setDirty} onRefreshBlockedChange={setEditorBusy} />
          )}
          {!state.loading && session && section === "system" && (
            <SystemAdministration api={api} session={session} />
          )}
          {!state.loading&&session?.user.permissions?.includes('retention.manage')&&section==='activity'&&<DataRetention api={api} session={session}/>}
          {!state.loading&&session?.user.permissions?.includes('audit.business.read')&&section==='activity'&&<ActivityView api={api}/>}
          {!state.loading &&
            session?.user.permissions?.includes("staff.manage") &&
            section === "staff" && <StaffAccess api={api} session={session} />}
        </div>
        {!state.loading && session && sessionStatus === "active" && (
          <TutorialWorkspace
            key={session.user.reference}
            api={api}
            session={session}
            navigate={navigate}
            section={section}
          />
        )}
        {!state.loading && session && (
          <footer className="twe-portal-footer">
            <AppBottomBar businessName="Travel With Ease" variant="footer" />
          </footer>
        )}
        </Suspense></LoadBoundary>
        {!state.loading && !session && !dirty && state.error && (
          <Button variant="ghost" type="button" onClick={load}>
            Retry connection
          </Button>
        )}
        <ERPConfirmDialog open={Boolean(pendingExit)} title={pendingExit?.kind === "logout" ? "Discard changes and sign out?" : "Discard unsaved changes?"}
          message={pendingExit?.kind === "logout" ? "Your unsaved edits will be lost before this session ends." : "Your unsaved edits will be lost when you leave this workspace."}
          confirmLabel={pendingExit?.kind === "logout" ? "Discard and sign out" : "Discard and continue"}
          onCancel={() => setPendingExit(null)} onConfirm={() => { const action = pendingExit; setPendingExit(null); if (action?.kind === "logout") { void logout(action.all, true); } else if (action?.kind === "navigate") { setDirty(false); openDestination(action.next, action.options); } }} />
      </PageShell>
      <AppUpdateNotice appName="Travel With Ease CMS" mode="prompt"
        enabled={Boolean(session) && (import.meta.env.PROD || import.meta.env.VITE_ENABLE_APP_UPDATE_NOTICE === "true")}
        checkIntervalMs={60_000} dailyRefreshHourUtc={2}
        expectedDocumentMarker={'meta[name="faako-app"][content="travel-with-ease-cms"]'} className="twe-app-update-notice"
        refreshBlocked={refreshBlocked}
        refreshBlockedMessage={transientWorkspace ? "Finish your current work and return to Overview or Content to refresh." : "Save your changes and finish the current action before refreshing."} />
    </div>
  );
}

export default function App() {
  return (
    <UiSystemProvider appSystem={appSystem} toastPresentation="twe">
      <StaffWorkspace />
    </UiSystemProvider>
  );
}
