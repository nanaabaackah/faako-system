import { useEffect, useState } from "react";
import {
  AnimatedLoadingState,
  Checkbox,
  ERPActionBar,
  ERPFieldGroup,
  ERPNotice,
  ERPPrimaryAction,
  ERPSecondaryAction,
  ErpPanel,
  ErpPanelGrid,
  ErpPanelHeader,
  SecurityActionButton,
  SecurityState,
  StackGroup,
} from "@faako/ui";
import { apiGet, apiPost, ApiError } from "../../api/client";
import { useTransientToast } from "../../hooks/useTransientToast";
import { formatDateTime } from "../../utils/formatters";

const DEFAULT_PREFS = {
  email: false,
  slack: false,
  sms: false,
  notifyOffline: true,
  notifyDegraded: true,
  emailRecipients: "",
  slackChannel: "",
  smsRecipients: "",
};

/** Who hears about a service problem, and how. Covers every organisation. */
const AlertSettings = () => {
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [status, setStatus] = useState({ tone: "", message: "" });
  useTransientToast({ id: "settings-action", feedback: status, setFeedback: setStatus });
  const [isSaving, setIsSaving] = useState(false);
  const [isTestingEmail, setIsTestingEmail] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoadingPrefs, setIsLoadingPrefs] = useState(true);
  const [hasSession, setHasSession] = useState(true);
  const [canManagePlatform, setCanManagePlatform] = useState(true);
  const [isSmsAvailable, setIsSmsAvailable] = useState(false);
  const [storageMode, setStorageMode] = useState("memory");
  const [lastEmailSentAt, setLastEmailSentAt] = useState(null);

  useEffect(() => {
    const loadPrefs = async () => {
      try {
        const payload = await apiGet("/api/alerts/preferences", {
          fallbackMessage: "Unable to load alert preferences",
        });
        setPrefs((prev) => ({
          ...prev,
          email: Boolean(payload.emailEnabled),
          sms: Boolean(payload.smsEnabled),
          notifyOffline: payload.notifyOffline ?? prev.notifyOffline,
          notifyDegraded: payload.notifyDegraded ?? prev.notifyDegraded,
          emailRecipients: payload.emailRecipients ?? prev.emailRecipients,
          smsRecipients: payload.smsRecipients ?? prev.smsRecipients,
        }));
        setIsSmsAvailable(Boolean(payload.smsAvailable));
        setStorageMode(payload.storageMode === "database" ? "database" : "memory");
        setLastEmailSentAt(payload.lastEmailSentAt ?? null);
        setIsLoaded(true);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setHasSession(false);
          setStatus({ tone: "error", message: "Sign in again to manage alert settings." });
        } else if (err instanceof ApiError && err.status === 403) {
          setCanManagePlatform(false);
        } else {
          setStatus({ tone: "error", message: err.message });
        }
      } finally {
        setIsLoadingPrefs(false);
      }
    };
    loadPrefs();
  }, []);

  const togglePref = (key) => {
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const updatePref = (key, value) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setStatus({ tone: "", message: "" });
    try {
      const payload = await apiPost(
        "/api/alerts/preferences",
        {
          emailEnabled: prefs.email,
          smsEnabled: prefs.sms,
          notifyOffline: prefs.notifyOffline,
          notifyDegraded: prefs.notifyDegraded,
          emailRecipients: prefs.emailRecipients,
          smsRecipients: prefs.smsRecipients,
        },
        {
          fallbackMessage: "Unable to save alert preferences",
        }
      );
      setPrefs((prev) => ({
        ...prev,
        email: Boolean(payload.emailEnabled),
        sms: Boolean(payload.smsEnabled),
        notifyOffline: payload.notifyOffline ?? prev.notifyOffline,
        notifyDegraded: payload.notifyDegraded ?? prev.notifyDegraded,
        emailRecipients: payload.emailRecipients ?? prev.emailRecipients,
        smsRecipients: payload.smsRecipients ?? prev.smsRecipients,
      }));
      setIsSmsAvailable(Boolean(payload.smsAvailable));
      setStorageMode(payload.storageMode === "database" ? "database" : "memory");
      setLastEmailSentAt(payload.lastEmailSentAt ?? lastEmailSentAt);
      setStatus({ tone: "success", message: "Alert preferences saved." });
      setIsLoaded(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setHasSession(false);
        setStatus({ tone: "error", message: "Sign in again to manage alert settings." });
      } else {
        setStatus({ tone: "error", message: err.message });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestEmail = async () => {
    setIsTestingEmail(true);
    setStatus({ tone: "", message: "" });
    try {
      const emailRecipients = prefs.emailRecipients.trim();
      const payload = await apiPost("/api/alerts/test-email", emailRecipients ? { emailRecipients } : {}, {
        fallbackMessage: "Unable to send test email",
      });
      setStatus({ tone: "success", message: "Test email sent." });
      setLastEmailSentAt(payload?.sentAt ?? new Date().toISOString());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setHasSession(false);
        setStatus({ tone: "error", message: "Sign in again to manage alert settings." });
      } else {
        setStatus({ tone: "error", message: err.message });
      }
    } finally {
      setIsTestingEmail(false);
    }
  };

  if (isLoadingPrefs) return <AnimatedLoadingState compact className="panel" title="Loading alert settings" />;
  if (!canManagePlatform) {
    return <ERPNotice compact tone="info" title="Service alerts" message="Service alerts cover every organisation, so only the platform administrator can change them." />;
  }

  return (
    <>
      {!hasSession ? (
        <SecurityState
          compact
          stateId="session-expired"
          message="Sign in again to load or change alert settings. No changes were saved."
          actions={<SecurityActionButton onClick={() => window.location.assign("/login")}>Sign in</SecurityActionButton>}
        />
      ) : status.message ? (
        <ERPNotice compact tone={status.tone === "error" ? "error" : status.tone || "info"}
          title={status.tone === "success" ? "Settings updated" : "Settings unavailable"} message={status.message} />
      ) : null}
      <ErpPanelGrid>
        <ErpPanel>
          <ErpPanelHeader
            title="Alert subscriptions"
          />
          <StackGroup>
            <Checkbox
                checked={prefs.email}
                onChange={() => togglePref("email")}
                disabled={!hasSession}
                label="Email alerts"
              />
            <Checkbox
                checked={prefs.sms}
                onChange={() => togglePref("sms")}
                disabled={!isSmsAvailable || !hasSession}
                label={isSmsAvailable ? "SMS alerts" : "SMS alerts (unavailable)"}
              />
            <ERPFieldGroup className="form-field" label="Email recipients">
              <input
                className="input"
                type="text"
                placeholder="ops@company.com"
                value={prefs.emailRecipients}
                onChange={(event) => updatePref("emailRecipients", event.target.value)}
                disabled={!hasSession}
              />
            </ERPFieldGroup>
            <ERPFieldGroup className="form-field" label="SMS recipients">
              <input
                className="input"
                type="text"
                placeholder="+15550100, +233241234567"
                value={prefs.smsRecipients}
                onChange={(event) => updatePref("smsRecipients", event.target.value)}
                disabled={!isSmsAvailable || !hasSession}
              />
            </ERPFieldGroup>
            <ERPActionBar className="header-actions" align="start">
              <ERPPrimaryAction
                className="button button-primary"
                onClick={handleSave}
                loading={isSaving}
                disabled={!hasSession}
                loadingLabel="Saving..."
              >
                Save preferences
              </ERPPrimaryAction>
              <ERPSecondaryAction
                className="button button-ghost"
                onClick={handleTestEmail}
                loading={isTestingEmail}
                loadingLabel="Sending..."
                disabled={
                  !prefs.email || !isLoaded || !hasSession
                }
              >
                Send test email
              </ERPSecondaryAction>
            </ERPActionBar>
            <p className="muted">
              Last email sent{" "}
              {lastEmailSentAt ? formatDateTime(lastEmailSentAt) : "not yet available"}.
            </p>
          </StackGroup>
        </ErpPanel>

        <ErpPanel>
          <ErpPanelHeader
            title="Alert triggers"
          />
          <StackGroup>
            <Checkbox
                checked={prefs.notifyOffline}
                onChange={() => togglePref("notifyOffline")}
                disabled={!hasSession}
                label="Notify when a service is offline"
              />
            <Checkbox
                checked={prefs.notifyDegraded}
                onChange={() => togglePref("notifyDegraded")}
                disabled={!hasSession}
                label="Notify when a service is degraded"
              />
            {storageMode !== "database" ? <ERPNotice tone="warning" message="Alert settings may be lost after a restart." compact /> : null}
          </StackGroup>
        </ErpPanel>
      </ErpPanelGrid>
    </>
  );
};

export default AlertSettings;
