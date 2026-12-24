import SearchField from "../../../components/SearchField.jsx";
import { TableSortHeader, tableDate, useTableView } from "../../../components/TableControls.jsx";
import TablePagination from "../../../components/TablePagination.jsx";
import PortalAction from "../../../components/PortalAction.jsx";
import { faRotateRight, faTrash, faMoneyCheckDollar } from "../../../icons/iconSet.js";
import { getLineProductName } from "../waterOrderDisplay.js";

function WaterLedgerLoading({ label }) {
  return (
    <p className="water-module-empty water-module-loading-copy" role="status" aria-live="polite">
      {label}
    </p>
  );
}

// Pay-later orders show their due date; past it, with money owed, "Overdue".
function OrderDue({ order, formatDate }) {
  if (!order?.dueDate) return null;
  return order.overdue
    ? <span className="water-module-order-pill is-overdue">Overdue · due {formatDate(order.dueDate)}</span>
    : <span className="water-module-order-subnote">Due {formatDate(order.dueDate)}</span>;
}

export default function WaterLedgersSection({
  module = "orders",
  canRecordSales = false,
  loading,
  saving,
  filteredOrders = [],
  orders = [],
  getOrderStatusLabel,
  orderQuery,
  setOrderQuery,
  orderStatusFilter,
  setOrderStatusFilter,
  orderStatusOptions,
  activeOrderId,
  openOrderEditor,
  handleOrderDelete,
  openCollection,
  openReceipt,
  canReconcilePayments,
  formatDate,
  formatCurrency,
  normalizeSalePaymentStatus,
  getSalePaymentStatusLabel,
  stockTimeline,
  canViewCost,
  netMovement,
  activeLedgerItem,
  openStockEntryEditor,
  handleStockEntryUndo,
  expenses,
  stockScopeLabel,
  isAllTimeStockView,
  openExpenseEditor,
  handleExpenseDelete,
}) {
  const ordersTable = useTableView(filteredOrders, {
    position: (_, index) => index,
    date: (order) => tableDate(order.date),
    customer: (order) => order.customerName || "Walk-in",
    status: (order) => getOrderStatusLabel(order.paymentStatus),
    quantity: (order) => order.lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0),
    price: (order) => order.lines.length === 1 ? Number(order.lines[0].unitPrice) : null,
    total: (order) => Number(order.totalAmount),
    paid: (order) => Number(order.amountPaidCents),
    balance: (order) => Number(order.balanceDueCents),
  }, { resetKey: `${orderQuery}|${orderStatusFilter}` });
  const stockTable = useTableView(stockTimeline, {
    position: (_, index) => index,
    date: (entry) => tableDate(entry.date),
    type: (entry) => entry.label,
    details: (entry) => entry.detail,
    quantity: (entry) => Number(entry.quantity),
    value: (entry) => entry.amount == null ? null : Number(entry.amount),
  }, { resetKey: stockScopeLabel });
  const expensesTable = useTableView(expenses, {
    position: (_, index) => index,
    date: (expense) => tableDate(expense.date),
    category: (expense) => expense.category,
    description: (expense) => expense.description,
    amount: (expense) => Number(expense.amount),
  }, { resetKey: stockScopeLabel });
  // Pack quantities and prices differ by product, so the footer totals money only.
  const orderSummary = filteredOrders.reduce(
    (accumulator, order) => ({
      count: accumulator.count + 1,
      total: accumulator.total + (Number(order.totalAmount) || 0),
      paid: accumulator.paid + (Number(order.amountPaidCents) || 0),
      balance: accumulator.balance + (Number(order.balanceDueCents) || 0),
    }),
    { count: 0, total: 0, paid: 0, balance: 0 }
  );
  const stockSummary = stockTimeline.reduce(
    (accumulator, entry) => {
      accumulator.count += 1;
      accumulator.quantity += Number(entry.quantity) || 0;
      accumulator.value += entry.amount === null ? 0 : Number(entry.amount) || 0;
      return accumulator;
    },
    { count: 0, quantity: 0, value: 0 }
  );
  const expenseSummary = expenses.reduce(
    (accumulator, expense) => {
      accumulator.count += 1;
      accumulator.amount += Number(expense.amount) || 0;
      return accumulator;
    },
    { count: 0, amount: 0 }
  );

  return (
    <section className="water-module-ledgers">
      {module === "orders" && <article id="water-orders" tabIndex={-1} aria-label="Water orders" className="admin-card water-module-table-card water-module-table-card--orders">
        <div className="water-module-card-head">
          <div>
            <h2 className="water-module-card-title">Order list</h2>
          </div>
          <span className="water-module-card-tag">
            {filteredOrders.length}/{orders.length}
          </span>
        </div>
        {loading ? (
          <WaterLedgerLoading label="Loading Water orders…" />
        ) : orders.length ? (
          <>
            <div className="water-module-orders-toolbar">
              <SearchField
                value={orderQuery}
                onChange={(event) => setOrderQuery(event.target.value)}
                onClear={() => setOrderQuery("")}
                placeholder="Search customer, phone, order #"
                aria-label="Search orders"
                className="water-module-orders-search"
              />
              <div className="water-module-status-filters" aria-label="Order status filters">
                {orderStatusOptions.map((option) => {
                  const isActive = orderStatusFilter === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`water-module-status-filter ${isActive ? "is-active" : ""}`}
                      onClick={() => setOrderStatusFilter(option.value)}
                      aria-pressed={isActive}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredOrders.length ? (
              <div className="water-module-table-wrap">
                <TablePagination {...ordersTable.pagination} header />
                <table className="water-module-table water-module-table--orders">
                  <thead>
                    <tr>
                      <TableSortHeader {...ordersTable} column="position">#</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="date">Date</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="customer">Customer</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="status">Status</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="quantity">Qty</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="price">Price</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="total">Total</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="paid">Paid</TableSortHeader>
                      <TableSortHeader {...ordersTable} column="balance">Balance</TableSortHeader>
                      <th><span className="water-module-visually-hidden">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordersTable.rows.flatMap((order) => {
                      const position = filteredOrders.indexOf(order) + 1;
                      const mixed = order.lines.length > 1;
                      const lineRow = (sale) => {
                        const paymentStatus = normalizeSalePaymentStatus(sale.paymentStatus, sale.paymentMethod);
                        const isActive = Number(activeOrderId) === Number(sale.id);
                        const productName = getLineProductName(sale);
                        const editLabel = mixed
                          ? `Edit ${productName} in water order ${order.orderId}`
                          : `Edit water order ${sale.id}`;
                        return (
                          <tr
                            key={`line-${sale.id}`}
                            className={`water-module-order-row${mixed ? " is-order-line" : ""}${isActive ? " is-active" : ""}`}
                            onClick={canRecordSales ? () => openOrderEditor(sale) : undefined}
                            onKeyDown={(event) => {
                              if (canRecordSales && (event.key === "Enter" || event.key === " ")) {
                                event.preventDefault();
                                openOrderEditor(sale);
                              }
                            }}
                            tabIndex={canRecordSales ? 0 : undefined}
                            aria-label={canRecordSales ? editLabel : undefined}
                          >
                            <td data-label="#" className={mixed ? "is-empty-cell" : undefined}>
                              {mixed ? null : <span className="water-module-table-value">{position}</span>}
                            </td>
                            <td data-label="Date" className={mixed ? "is-empty-cell" : undefined}>
                              {mixed ? null : <span className="water-module-table-value">{formatDate(sale.date)}</span>}
                            </td>
                            <td data-label={mixed ? "Product" : "Customer"}>
                              <div className="water-module-order-primary water-module-table-value">
                                {mixed ? <strong>{productName}</strong> : <>
                                  <strong>{sale.customerName || "Walk-in"}</strong>
                                  <span>{productName}</span>
                                </>}
                              </div>
                            </td>
                            <td data-label="Status">
                              <div className="water-module-order-status water-module-table-value">
                                <span className={`water-module-order-pill is-${paymentStatus}`}>
                                  {getSalePaymentStatusLabel(sale.paymentStatus, sale.paymentMethod)}
                                </span>
                                {mixed ? null : <OrderDue order={order} formatDate={formatDate} />}
                              </div>
                            </td>
                            <td data-label="Qty">
                              <span className="water-module-table-value">{Number(sale.quantity) || 0}</span>
                            </td>
                            <td data-label="Price">
                              <span className="water-module-table-value">{formatCurrency(sale.unitPrice)}</span>
                            </td>
                            <td data-label="Total">
                              <div className="water-module-order-total water-module-table-value">
                                <strong>{formatCurrency(sale.totalAmount)}</strong>
                              </div>
                            </td>
                            <td data-label="Paid"><span className="water-module-table-value">{formatCurrency(sale.amountPaidCents)}{sale.legacyPaymentCompatibility ? " · Legacy" : ""}</span></td>
                            <td data-label="Balance"><span className="water-module-table-value">{formatCurrency(sale.balanceDueCents)}</span></td>
                            <td className="water-module-order-actions" data-label="Action">
                              {canRecordSales && <PortalAction icon={faMoneyCheckDollar} label={`Payment history for sale ${sale.id}`} onClick={(event) => openCollection(sale, event)} onKeyDown={(event) => event.stopPropagation()} disabled={saving || loading || (!canReconcilePayments && (sale.legacyPaymentCompatibility || sale.balanceDueCents <= 0))} />}
                              {canRecordSales ? <PortalAction
                                type="button"
                                className="water-module-row-delete"
                                onClick={(event) => handleOrderDelete(sale, event)}
                                onKeyDown={(event) => event.stopPropagation()}
                                label={mixed ? `Archive ${productName} in water order ${order.orderId}` : `Archive water order ${sale.id}`}
                                action="archive" icon={faTrash}
                                disabled={saving || loading || sale.amountPaidCents > 0}
                              /> : null}
                            </td>
                          </tr>
                        );
                      };
                      if (!mixed) return [lineRow(order.lines[0])];
                      return [
                        <tr key={`order-${order.orderId}`} className="water-module-order-head" aria-label={`Water order ${order.orderId}, ${order.lines.length} products`}>
                          <td data-label="#"><span className="water-module-table-value">{position}</span></td>
                          <td data-label="Date"><span className="water-module-table-value">{formatDate(order.date)}</span></td>
                          <td data-label="Customer">
                            <div className="water-module-order-primary water-module-table-value">
                              <strong>{order.customerName || "Walk-in"}</strong>
                              <span>Order #{order.orderId} · {order.lines.length} products</span>
                            </div>
                          </td>
                          <td data-label="Status">
                            <div className="water-module-order-status water-module-table-value">
                              <span className={`water-module-order-pill is-${order.paymentStatus}`}>
                                {getOrderStatusLabel(order.paymentStatus)}
                              </span>
                              <OrderDue order={order} formatDate={formatDate} />
                            </div>
                          </td>
                          <td data-label="Qty" className="is-empty-cell" />
                          <td data-label="Price" className="is-empty-cell" />
                          <td data-label="Total">
                            <div className="water-module-order-total water-module-table-value">
                              <strong>{formatCurrency(order.totalAmount)}</strong>
                            </div>
                          </td>
                          <td data-label="Paid"><span className="water-module-table-value">{formatCurrency(order.amountPaidCents)}</span></td>
                          <td data-label="Balance"><span className="water-module-table-value">{formatCurrency(order.balanceDueCents)}</span></td>
                          <td className="water-module-order-actions" data-label="Action">
                            {canRecordSales && openReceipt ? <PortalAction icon={faMoneyCheckDollar}
                              label={`Record payment for water order ${order.orderId}`}
                              onClick={(event) => { event.stopPropagation(); openReceipt(order); }}
                              disabled={saving || loading || order.balanceDueCents <= 0} /> : null}
                          </td>
                        </tr>,
                        ...order.lines.map(lineRow),
                      ];
                    })}
                  </tbody>
                  <tfoot className="admin-table-footer">
                    <tr>
                      <td className="admin-table-summary-cell is-count" data-label="Summary">
                        <span className="admin-table-summary-value">{orderSummary.count} orders</span>
                      </td>
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell" data-label="Total">
                        <span className="admin-table-summary-value">{formatCurrency(orderSummary.total)}</span>
                      </td>
                      <td className="admin-table-summary-cell" data-label="Paid">{formatCurrency(orderSummary.paid)}</td>
                      <td className="admin-table-summary-cell" data-label="Balance">{formatCurrency(orderSummary.balance)}</td>
                      <td className="admin-table-summary-cell is-empty" />
                    </tr>
                  </tfoot>
                </table>
                <TablePagination {...ordersTable.pagination} />
              </div>
            ) : (
              <p className="water-module-empty">No orders match this filter.</p>
            )}
          </>
        ) : (
          <p className="water-module-empty">No orders yet.</p>
        )}
      </article>}

      {module === "stock" && <article id="water-stock" tabIndex={-1} aria-label="Water stock movement" className="admin-card water-module-table-card">
        <div className="water-module-card-head">
          <div>
            <h2 className="water-module-card-title">Stock Movement</h2>
          </div>
          <span className="water-module-card-tag">Net movement {netMovement}</span>
        </div>
        {loading ? (
          <WaterLedgerLoading label="Loading stock movement…" />
        ) : stockTimeline.length ? (
          <div className="water-module-table-wrap water-module-table-wrap--stock">
            <TablePagination {...stockTable.pagination} header />
            <table className="water-module-table water-module-table--stock">
              <thead>
                <tr>
                  <TableSortHeader {...stockTable} column="position">#</TableSortHeader>
                  <TableSortHeader {...stockTable} column="date">Date</TableSortHeader>
                  <TableSortHeader {...stockTable} column="type">Type</TableSortHeader>
                  <TableSortHeader {...stockTable} column="details">Details</TableSortHeader>
                  <TableSortHeader {...stockTable} column="quantity">Qty</TableSortHeader>
                  <TableSortHeader {...stockTable} column="value">Value</TableSortHeader>
                  <th><span className="water-module-visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {stockTable.rows.map((entry) => {
                  const isActive =
                    activeLedgerItem?.type === entry.type &&
                    Number(activeLedgerItem?.id) === Number(entry.sourceId);
                  return (
                    <tr
                      key={entry.id}
                      className={`${canViewCost ? "water-module-click-row" : ""} ${isActive ? "is-active" : ""}`}
                      onClick={canViewCost ? () => openStockEntryEditor(entry) : undefined}
                      onKeyDown={(event) => {
                        if (canViewCost && (event.key === "Enter" || event.key === " ")) {
                          event.preventDefault();
                          openStockEntryEditor(entry);
                        }
                      }}
                      tabIndex={canViewCost ? 0 : undefined}
                      aria-label={canViewCost ? `Edit ${entry.label.toLowerCase()} ${entry.sourceId || ""}` : undefined}
                    >
                      <td data-label="#">
                        <span className="water-module-table-value">{stockTimeline.indexOf(entry) + 1}</span>
                      </td>
                      <td data-label="Date">
                        <span className="water-module-table-value">{formatDate(entry.date)}</span>
                      </td>
                      <td data-label="Type">
                        <span className="water-module-table-value">{entry.label}</span>
                      </td>
                      <td data-label="Details">
                        <span className="water-module-table-value">{entry.detail}</span>
                      </td>
                      <td data-label="Qty" className={entry.quantity < 0 ? "is-negative" : "is-positive"}>
                        <span className="water-module-table-value">
                          {entry.quantity > 0 ? `+${entry.quantity}` : entry.quantity}
                        </span>
                      </td>
                      <td data-label="Value">
                        <span className="water-module-table-value">
                          {entry.amount === null ? "—" : formatCurrency(entry.amount)}
                        </span>
                      </td>
                      <td className="water-module-order-actions" data-label="Action">
                        {canViewCost ? <PortalAction
                          type="button"
                          className="water-module-row-undo"
                          onClick={(event) => handleStockEntryUndo(entry, event)}
                          onKeyDown={(event) => event.stopPropagation()}
                          label={`Undo ${entry.label.toLowerCase()} ${entry.sourceId || ""}`} icon={faRotateRight}
                          disabled={saving || loading}
                        /> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            <tfoot className="admin-table-footer">
              <tr>
                  <td className="admin-table-summary-cell is-count" data-label="Summary">
                    <span className="admin-table-summary-value">{stockSummary.count} entries</span>
                  </td>
                  <td className="admin-table-summary-cell is-empty" />
                  <td className="admin-table-summary-cell is-empty" />
                  <td className="admin-table-summary-cell is-empty" />
                  <td className="admin-table-summary-cell" data-label="Qty">
                    <span className="admin-table-summary-value">
                      {stockSummary.quantity > 0 ? `+${stockSummary.quantity}` : stockSummary.quantity}
                    </span>
                  </td>
                  <td className="admin-table-summary-cell" data-label="Value">
                    <span className="admin-table-summary-value">
                      {canViewCost ? formatCurrency(stockSummary.value) : "Restricted"}
                    </span>
                  </td>
                  <td className="admin-table-summary-cell is-empty" />
                </tr>
              </tfoot>
            </table>
            <TablePagination {...stockTable.pagination} />
          </div>
        ) : (
          <p className="water-module-empty">
            {isAllTimeStockView
              ? "No stock movement recorded yet."
              : `No stock movement in ${stockScopeLabel}.`}
          </p>
        )}
      </article>}

      {module === "stock" && canViewCost ? <article className="admin-card water-module-table-card">
        <div className="water-module-card-head">
          <div>
            <h2 className="water-module-card-title">Expenses</h2>
          </div>
        </div>
        {loading ? (
          <WaterLedgerLoading label="Loading Water expenses…" />
        ) : expenses.length ? (
          <div className="water-module-table-wrap">
            <TablePagination {...expensesTable.pagination} header />
            <table className="water-module-table water-module-table--expenses">
              <thead>
                <tr>
                  <TableSortHeader {...expensesTable} column="position">#</TableSortHeader>
                  <TableSortHeader {...expensesTable} column="date">Date</TableSortHeader>
                  <TableSortHeader {...expensesTable} column="category">Category</TableSortHeader>
                  <TableSortHeader {...expensesTable} column="description">Description</TableSortHeader>
                  <TableSortHeader {...expensesTable} column="amount">Amount</TableSortHeader>
                  <th><span className="water-module-visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {expensesTable.rows.map((expense) => {
                  const isActive =
                    activeLedgerItem?.type === "expense" &&
                    Number(activeLedgerItem?.id) === Number(expense.id);
                  return (
                    <tr
                      key={expense.id}
                      className={`water-module-click-row ${isActive ? "is-active" : ""}`}
                      onClick={() => openExpenseEditor(expense)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openExpenseEditor(expense);
                        }
                      }}
                      tabIndex={0}
                      aria-label={`Edit water expense ${expense.id}`}
                    >
                      <td data-label="#">
                        <span className="water-module-table-value">{expenses.indexOf(expense) + 1}</span>
                      </td>
                      <td data-label="Date">
                        <span className="water-module-table-value">{formatDate(expense.date)}</span>
                      </td>
                      <td data-label="Category">
                        <span className="water-module-table-value">{expense.category}</span>
                      </td>
                      <td data-label="Details">
                        <span className="water-module-table-value">{expense.description}</span>
                      </td>
                      <td data-label="Amount">
                        <span className="water-module-table-value">{formatCurrency(expense.amount)}</span>
                      </td>
                      <td className="water-module-order-actions" data-label="Action">
                        <PortalAction
                          type="button"
                          className="water-module-row-delete"
                          onClick={(event) => handleExpenseDelete(expense, event)}
                          onKeyDown={(event) => event.stopPropagation()}
                          label={`Archive water expense ${expense.id}`} action="archive" icon={faTrash}
                          disabled={saving || loading}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="admin-table-footer">
                <tr>
                  <td className="admin-table-summary-cell is-count" data-label="Summary">
                    <span className="admin-table-summary-value">{expenseSummary.count} expenses</span>
                  </td>
                  <td className="admin-table-summary-cell is-empty" />
                  <td className="admin-table-summary-cell is-empty" />
                  <td className="admin-table-summary-cell is-empty" />
                  <td className="admin-table-summary-cell" data-label="Amount">
                    <span className="admin-table-summary-value">{formatCurrency(expenseSummary.amount)}</span>
                  </td>
                  <td className="admin-table-summary-cell is-empty" />
                </tr>
              </tfoot>
            </table>
            <TablePagination {...expensesTable.pagination} />
          </div>
        ) : (
          <p className="water-module-empty">
            {isAllTimeStockView
              ? "No extra expenses logged yet."
              : `No extra expenses in ${stockScopeLabel}.`}
          </p>
        )}
      </article> : null}
    </section>
  );
}
