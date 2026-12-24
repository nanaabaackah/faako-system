import { useMemo, useState } from "react";
import { AddCircle, Refresh } from "iconsax-react";
import WaterCustomerDrawer from "./WaterCustomerDrawer.jsx";
import SearchField from "../../../components/SearchField.jsx";
import PortalAction from "../../../components/PortalAction.jsx";
import TablePagination from "../../../components/TablePagination.jsx";
import { TableSortHeader, useTableView } from "../../../components/TableControls.jsx";
import LoadingSkeleton from "../../../components/LoadingSkeleton.jsx";

const accessors = { name: (customer) => customer.name, phone: (customer) => customer.phone };

export default function WaterCustomers({ customers, loading, error, onRetry, canCreate, onCreate, saving, createError, formatCurrency }) {
  const [selectedId, setSelectedId] = useState(null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const rows = useMemo(() => customers.filter((customer) => `${customer.name || ""} ${customer.phone || ""}`.toLowerCase().includes(query.trim().toLowerCase())), [customers, query]);
  const table = useTableView(rows, accessors, { resetKey: query });
  return (
    <section aria-label="Water customers" className="water-module-customers">
      {canCreate && <form className="admin-card water-module-card water-module-form" onSubmit={async (event) => {
        event.preventDefault();
        const customer = await onCreate(name.trim(), phone.trim());
        if (customer) { setName(""); setPhone(""); }
      }}>
        <h2 className="water-section-title">Add customer</h2>
        <label>Customer name<input required value={name} onChange={(event) => setName(event.target.value)} disabled={saving} maxLength={160} /></label>
        <label>Phone<input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} disabled={saving} maxLength={32} /></label>
        {createError && <p role="alert">{createError}</p>}
        <PortalAction label="Add customer" icon={AddCircle} action="add" type="submit" disabled={saving || !name.trim()} />
      </form>}
      <article className="admin-card water-module-table-card" aria-busy={loading}>
        <h2 className="water-section-title">Customer list</h2>
        {loading && !customers.length ? <LoadingSkeleton label="Loading Water customers…" /> : error ? <div role="alert"><p>{error}</p><PortalAction label="Retry customers" icon={Refresh} onClick={onRetry} /></div> : <>
          <SearchField aria-label="Search Water customers" placeholder="Search name or phone" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} />
          {rows.length ? <div className="water-module-table-wrap">
            <table className="water-module-table water-module-table--customers">
              <thead><tr><TableSortHeader {...table} column="name">Customer</TableSortHeader><TableSortHeader {...table} column="phone">Phone</TableSortHeader></tr></thead>
              <tbody>{table.rows.map((customer) => <tr key={customer.id} id={`water-customer-open-${customer.id}`}
                className={`water-module-click-row${selectedId === customer.id ? " is-active" : ""}`}
                tabIndex={0} aria-label={`Open customer ${customer.name}`}
                onClick={() => setSelectedId(customer.id)}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(customer.id); } }}>
                <td>{customer.name}</td><td>{customer.phone || "—"}</td>
              </tr>)}</tbody>
            </table>
            <TablePagination {...table.pagination} />
          </div> : <p className="water-module-empty">{query ? "No matching Water customers." : "No Water customers yet."}</p>}
        </>}
      </article>
      {selectedId && <WaterCustomerDrawer key={selectedId} customerId={selectedId} onClose={() => {
        const openerId = `water-customer-open-${selectedId}`;
        setSelectedId(null);
        requestAnimationFrame(() => (document.getElementById(openerId)
          || document.querySelector('[aria-label="Search Water customers"]'))?.focus());
      }} onSaved={onRetry} formatCurrency={formatCurrency} />}
    </section>
  );
}
