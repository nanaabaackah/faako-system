import { useState } from "react";
import { TextField, InlineNotice } from "@faako/ui";
import Button from "./ActionButton.jsx";
import Invitations from "./LazyInvitations.jsx";
import "../styles/activation.css";

export default function Activation({ status, api, onActivated, onSwitchAccount = () => {} }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(null);
  const [invitation, setInvitation] = useState(null);
  const [accountFile, setAccountFile] = useState(null);
  async function claim(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!invitation) {
        setInvitation(
          await api.post("/api/auth/activation/preview", {
            json: { code },
            responseMode: "data",
            headers: { "X-TWE-Session-Init": "1" },
          }),
        );
        return;
      }
      const result = await api.post("/api/auth/activation/claim", {
        json: { code },
        responseMode: "data",
        headers: { "X-TWE-Session-Init": "1" },
      });
      setCode("");
      setComplete(result);
    } catch {
      setCode("");
      setInvitation(null);
      setError(
        "We couldn't activate this account. Check your invitation or contact your workspace owner.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function importAccount(event) {
    event.preventDefault();
    if (!accountFile || accountFile.size > 900 * 1024) {
      setError("Choose a valid account migration file under 900 KiB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const bundle = JSON.parse(await accountFile.text());
      setComplete(await api.post("/api/auth/activation/import-account", {
        json: { bundle, confirmed: true }, responseMode: "data",
        headers: { "X-TWE-Session-Init": "1" },
      }));
      setAccountFile(null);
    } catch {
      setError("Account migration could not be completed. Check your file and account status.");
    } finally {
      setBusy(false);
    }
  }
  async function activateSuperadmin() {
    setBusy(true);
    setError("");
    try {
      setComplete(await api.post("/api/auth/activation/initial-superadmin", {
        json: { confirmed: true },
        responseMode: "data",
        headers: { "X-TWE-Session-Init": "1" },
      }));
    } catch {
      setError("Initial setup is unavailable. Check account status or contact your administrator.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="activation-panel" aria-labelledby="activation-heading">
      <h2 id="activation-heading">Activate your account</h2>
      <p className="activation-identity">Signed in as <strong>{status.email || "your work account"}</strong></p>
      <Button type="button" variant="ghost" disabled={busy} onClick={onSwitchAccount}>
        Try another account
      </Button>
      {status.status === "disabled" ? (
        <InlineNotice
          tone="warning"
          title="Account disabled"
          message="Contact your workspace owner."
        />
      ) : complete ? (
        <div role="status">
          <h3>Your {complete.role === "platform_admin" ? "Superadmin" : complete.role} account is ready</h3>
          <Button type="button" onClick={onActivated}>
            Enter workspace
          </Button>
        </div>
      ) : status.canImportAccount ? (
        <form onSubmit={importAccount}>
          <p>Import your approved staging account. Sign-in sessions and invitations are not transferred.</p>
          <label htmlFor="account-migration-file">Account migration file</label>
          <input id="account-migration-file" type="file" accept=".json,application/json" disabled={busy} onChange={event => setAccountFile(event.target.files?.[0] || null)} />
          <Button type="submit" disabled={busy || !accountFile} loading={busy}>Import my account</Button>
        </form>
      ) : status.canActivateSuperadmin ? (
        <div>
          <p>Your verified account is authorised for one-time initial Superadmin setup.</p>
          <Button type="button" disabled={busy} onClick={activateSuperadmin}>
            {busy ? "Activating account…" : "Activate Superadmin account"}
          </Button>
        </div>
      ) : (
        <form onSubmit={claim}>
          <p>Enter the invitation code sent to your email.</p>
          {invitation ? (
            <p role="status">
              <strong>{invitation.role === "owner" ? "Owner" : "Editor"} access</strong> · Expires{" "}
              {new Date(invitation.expiresAt).toLocaleString()}
            </p>
          ) : (
            <TextField
              label="Invitation code"
              autoComplete="off"
              required
              minLength={43}
              maxLength={43}
              value={code}
              onChange={(event) => setCode(event.target.value.trim())}
            />
          )}
          <Button type="submit" disabled={busy}>
            {invitation ? "Confirm account activation" : "Review invitation"}
          </Button>
          {invitation && (
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                setInvitation(null);
                setCode("");
              }}
            >
              Use another invitation
            </Button>
          )}
        </form>
      )}
      {error && (
        <InlineNotice
          tone="danger"
          title="Activation needs attention"
          message={error}
        />
      )}
      {(error || status.status === "disabled") && (
        <Button type="button" disabled={busy} onClick={onActivated}>
          Check account status
        </Button>
      )}
      {status.canIssueOwner && !status.canActivateSuperadmin && !status.canImportAccount && !complete && <Invitations api={api} installer />}
    </section>
  );
}
