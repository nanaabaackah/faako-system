import { useEffect, useState } from "react";
import {
  AnimatedLoadingState,
  ERPNotice,
  ERPPrimaryAction,
  ERPSecondaryAction,
  ErpPanel,
  ErpPanelHeader,
  StackGroup,
} from "@faako/ui";
import { apiGet, apiPatch } from "../../api/client";
import { refreshAuthSession } from "../../auth/authStore";
import { useConfirm } from "../../hooks/useConfirm";
import { useTransientToast } from "../../hooks/useTransientToast";
import downloadCsv from "../../utils/exportCsv";

const sumOwed = (tenants) => {
  const totals = {};
  for (const { currency, outstandingTotal } of tenants) {
    totals[currency] = (totals[currency] ?? 0) + Number(outstandingTotal || 0);
  }
  return Object.entries(totals).filter(([, amount]) => amount > 0)
    .map(([currency, amount]) => `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
};

const exportBalances = ({ tenants, generatedAt }) => downloadCsv(`rent_balances_${generatedAt.slice(0, 10)}.csv`, [
  ["Tenant", "Email", "Status", "Currency", "Monthly rent", "Opening balance", "Outstanding", "Lease start", "Lease end"],
  ...tenants.map((tenant) => [
    tenant.tenantName, tenant.tenantEmail, tenant.status, tenant.currency, tenant.monthlyRent,
    tenant.openingBalance, tenant.outstandingTotal, tenant.leaseStartDate?.slice(0, 10), tenant.leaseEndDate?.slice(0, 10),
  ]),
]);

export default function ModuleSettings() {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [savingKey, setSavingKey] = useState("");
  const [status, setStatus] = useState({ tone: "", message: "" });
  useTransientToast({ id: "module-settings", feedback: status, setFeedback: setStatus });

  useEffect(() => {
    let active = true;
    apiGet("/api/settings/modules", { fallbackMessage: "Unable to load modules" })
      .then((payload) => { if (active) setData(payload); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, []);

  const obligations = data?.rentObligations;
  const owed = obligations ? sumOwed(obligations.tenants) : [];

  const toggle = async (module) => {
    if (module.enabled) {
      const confirmed = await confirm({
        title: `Turn ${module.label} off?`,
        message: `${module.label} leaves the menu for everyone, and its emails and monthly updates stop. All records are kept, and you can turn it back on at any time.${
          module.key === "rent" && owed.length ? ` ${owed.join(" and ")} is still outstanding. Export the balances first.` : ""}`,
        confirmLabel: "Turn off",
      });
      if (!confirmed) return;
    }
    setSavingKey(module.key);
    try {
      const { modules } = await apiPatch(`/api/settings/modules/${module.key}`, { enabled: !module.enabled }, { fallbackMessage: "Unable to change this module" });
      setData((current) => ({ ...current, modules }));
      setStatus({ tone: "success", message: `${module.label} is ${module.enabled ? "off" : "on"}.` });
      // The menu reads the session, so refresh it now rather than at the next sign-in.
      await refreshAuthSession().catch(() => {});
    } catch (saveError) {
      setStatus({ tone: "error", message: saveError.message });
    } finally {
      setSavingKey("");
    }
  };

  return (
    <section className="page">
      <header className="page-header"><div><h1>Modules</h1></div></header>
      {error ? <ERPNotice tone="error" title="Modules unavailable" message={error} /> : null}
      {!data && !error ? <AnimatedLoadingState compact className="panel" title="Loading modules" message="" /> : null}
      {data?.modules.map((module) => (
        <ErpPanel key={module.key}>
          <ErpPanelHeader title={module.label} actions={<span className={`status-pill ${module.enabled ? "is-success" : ""}`}>{module.enabled ? "On" : "Off"}</span>} />
          <StackGroup>
            <p className="muted">{module.description}</p>
            {module.key === "rent" ? (
              <>
                <p>
                  {obligations.activeTenants} active {obligations.activeTenants === 1 ? "tenant" : "tenants"}.{" "}
                  {owed.length ? `${owed.join(" and ")} outstanding on ${new Date(obligations.generatedAt).toLocaleDateString()}.` : "Nothing outstanding."}
                </p>
                {!module.enabled ? <p className="muted">These balances keep growing with the date while Rent is off.</p> : null}
              </>
            ) : null}
            <div className="header-actions module-settings__actions">
              {module.key === "rent" ? (
                <ERPSecondaryAction disabled={!obligations.tenants.length} onClick={() => exportBalances(obligations)}>Export balances</ERPSecondaryAction>
              ) : null}
              {module.enabled ? (
                <ERPSecondaryAction loading={savingKey === module.key} loadingLabel="Saving..." onClick={() => void toggle(module)}>Turn off</ERPSecondaryAction>
              ) : (
                <ERPPrimaryAction loading={savingKey === module.key} loadingLabel="Saving..." onClick={() => void toggle(module)}>Turn on</ERPPrimaryAction>
              )}
            </div>
          </StackGroup>
        </ErpPanel>
      ))}
    </section>
  );
}
