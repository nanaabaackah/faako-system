import { useEffect, useMemo, useState } from "react";
import { ERPNotice, SelectField } from "@faako/ui";
import { apiGet } from "../../api/client";
import PaystackLinks from "../../components/PaystackLinks";
import { useTransientToast } from "../../hooks/useTransientToast";
import { readStoredSessionUser } from "../../utils/authSession";

/** Payment links and what clients have paid through them. */
export default function FinancePayments() {
  const user = useMemo(() => readStoredSessionUser(), []);
  const isAdmin = user?.role?.name === "Admin";
  const [organizationId, setOrganizationId] = useState(user?.organizationId ? String(user.organizationId) : "");
  const [organizations, setOrganizations] = useState([]);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState({ tone: "", message: "" });
  useTransientToast({ id: "finance-payments", feedback, setFeedback, consumeTones: ["success", "error"] });

  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    apiGet("/api/organizations", { fallbackMessage: "Unable to load organizations" })
      .then((payload) => { if (active) setOrganizations(Array.isArray(payload) ? payload : []); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [isAdmin]);

  return (
    <section className="page">
      <header className="page-header">
        <div><h1>Payments</h1></div>
        {organizations.length > 1 ? (
          <div className="header-actions">
            <SelectField ariaLabel="Organization" value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
              {organizations.map((organization) => <option key={organization.id} value={String(organization.id)}>{organization.name}</option>)}
            </SelectField>
          </div>
        ) : null}
      </header>
      {error ? <ERPNotice tone="error" title="Organizations unavailable" message={error} /> : null}
      {isAdmin && organizationId ? (
        <PaystackLinks
          key={organizationId}
          organizationId={organizationId}
          organizationName={organizations.find(({ id }) => String(id) === organizationId)?.name || ""}
          onError={(message) => setFeedback({ tone: "error", message })}
          onNotice={(message) => setFeedback({ tone: "success", message })}
        />
      ) : <ERPNotice tone="info" title="Payment links" message="Only an administrator can manage payment links." />}
    </section>
  );
}
