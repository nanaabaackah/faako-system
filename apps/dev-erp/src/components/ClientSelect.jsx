import { useEffect, useRef, useState } from "react";
import { SelectField } from "@faako/ui";
import { apiGet } from "../api/client";
import { readStoredSessionUser } from "../utils/authSession";
import { hasModuleAccess } from "../utils/moduleAccess";

/**
 * Links a record to a client and fills in their details. The details stay
 * editable, so an invoice keeps its own copy of the name and address.
 */
export default function ClientSelect({ value, organizationId, onSelect }) {
  const [clients, setClients] = useState([]);
  const user = readStoredSessionUser();
  const allowed = hasModuleAccess(user, "clients");

  useEffect(() => {
    if (!allowed) return undefined;
    let active = true;
    apiGet("/api/clients")
      .then((payload) => { if (active) setClients(Array.isArray(payload?.clients) ? payload.clients : []); })
      // The form still works with a typed name.
      .catch(() => {});
    return () => { active = false; };
  }, [allowed]);

  // Choosing another organisation drops a client that is not in it.
  const lastOrganization = useRef(organizationId);
  useEffect(() => {
    if (lastOrganization.current === organizationId) return;
    lastOrganization.current = organizationId;
    if (value) onSelect(null);
  }, [organizationId, value, onSelect]);

  // Clients belong to the signed-in person's organisation.
  const sameOrganization = !organizationId || String(organizationId) === String(user?.organizationId);
  if (!sameOrganization || (!clients.length && !value)) return null;
  const known = clients.some((client) => String(client.id) === String(value));
  return (
    <SelectField
      fieldClassName="form-field"
      label="Client record"
      value={value}
      onChange={(event) => onSelect(clients.find((client) => String(client.id) === event.target.value) ?? null)}
    >
      <option value="">Not linked</option>
      {value && !known ? <option value={value}>Current client</option> : null}
      {clients.map((client) => <option key={client.id} value={String(client.id)}>{client.name}</option>)}
    </SelectField>
  );
}
