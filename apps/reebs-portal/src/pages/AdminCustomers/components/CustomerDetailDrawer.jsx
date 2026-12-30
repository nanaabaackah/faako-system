import React from "react";
import {
  AnimatedLoadingState,
  ERPActionBar,
  ERPDangerAction,
  ERPDrawer,
  ERPFormNotice,
  ERPPrimaryAction,
  ERPSecondaryAction,
  SelectField,
} from "@faako/ui";
import { Link } from "react-router-dom";
import { REEBS_MODULE_KEYS, isReebsModuleActive } from "@faako/config";
import {
  centsToMoneyAmount,
  formatDate,
  formatMoney,
  getSegmentLabel,
  isOpenFollowUpTask,
} from "../crmShared";
import { getEnquiryDifferences, isWebsiteEnquiry } from "../enquiryIdentity";
import CustomerActivityList from "./CustomerActivityList";
import CustomerFormFields from "./CustomerFormFields";

const CONTACT_REQUEST_STATUS_OPTIONS = [
  { value: "new", label: "New" },
  { value: "reviewing", label: "Reviewing" },
  { value: "waiting_customer", label: "Waiting customer" },
  { value: "quoted", label: "Quoted" },
  { value: "converted", label: "Converted" },
  { value: "closed", label: "Closed" },
  { value: "spam", label: "Spam" },
];

// One customer opens in the shared side panel (CS-09): profile, edit form and history.
export default function CustomerDetailDrawer({
  isOpen,
  customer,
  detailForm,
  detail,
  detailLoading,
  detailSaving,
  detailError,
  onDetailErrorClear,
  selectedSegment,
  selectedTotals,
  canViewFinancials,
  canEditCustomer,
  canArchiveCustomer,
  canReactivateCustomer,
  reactivatingCustomerId,
  onReactivate,
  removingCustomerId,
  requestStatusSavingId,
  taskSavingId,
  onCompleteTask,
  onClose,
  onSave,
  onArchive,
  onFormChange,
  onRequestStatusChange,
}) {
  if (!isOpen || !customer) return null;

  const formId = `crm-customer-form-${customer.id}`;
  const isArchiving = removingCustomerId === customer.id;
  // An archived customer opens read-only (D1): reactivate first to edit.
  const isArchived = Boolean(customer.deletedAt);
  const canEdit = canEditCustomer && !isArchived;
  const canArchive = canArchiveCustomer && !isArchived;
  const canReactivate = canReactivateCustomer && isArchived;
  const description = [
    customer.reference,
    customer.customerType === "organization" ? "Organization" : "Individual",
    customer.createdAt ? `Added ${formatDate(customer.createdAt)}` : "",
  ].filter(Boolean).join(" · ");
  const hasFooter = canEdit || canArchive || canReactivate;
  // Bookings and Orders are switched off in v1 (CS-10): their history shows here
  // read-only, and there is no link into a module that would only redirect.
  const canStartBooking = canEdit && isReebsModuleActive(REEBS_MODULE_KEYS.BOOKINGS);
  const canStartOrder = canEdit && isReebsModuleActive(REEBS_MODULE_KEYS.ORDERS);
  const hasQuickActions = canStartBooking || canStartOrder || Boolean(customer.phone || customer.email);

  return (
    <ERPDrawer
      open
      side="right"
      className="crm-drawer"
      title={detailForm.name || customer.name || "Customer"}
      description={description}
      closeLabel="Close customer"
      onClose={onClose}
      footer={hasFooter ? (
        <ERPActionBar align="end">
          {canReactivate ? (
            <ERPSecondaryAction
              onClick={() => onReactivate(customer)}
              loading={reactivatingCustomerId === customer.id}
              loadingLabel="Reactivating..."
            >
              Reactivate
            </ERPSecondaryAction>
          ) : null}
          {canArchive ? (
            <ERPDangerAction
              onClick={() => onArchive(customer)}
              loading={isArchiving}
              loadingLabel="Archiving..."
              disabled={detailSaving}
            >
              Archive
            </ERPDangerAction>
          ) : null}
          {canEdit ? (
            <ERPPrimaryAction
              type="submit"
              form={formId}
              loading={detailSaving}
              loadingLabel="Saving..."
              disabled={detailLoading || isArchiving}
            >
              Save changes
            </ERPPrimaryAction>
          ) : null}
        </ERPActionBar>
      ) : null}
    >
      <div className="crm-detail-meta">
        {isArchived ? (
          <span className="crm-pill is-archived">Archived</span>
        ) : (
          <span className={`crm-pill is-${selectedSegment}`}>{getSegmentLabel(selectedSegment)}</span>
        )}
      </div>

      {isArchived ? (
        <ERPFormNotice tone="warning" title="Archived customer">
          Archived on {formatDate(customer.deletedAt)}. This record is read-only.
          {canReactivateCustomer ? " Reactivate it to make changes." : " An Owner or Admin can reactivate it."}
        </ERPFormNotice>
      ) : null}

      {detailLoading ? (
        <AnimatedLoadingState
          compact
          className="admin-module-loading"
          title="Loading customer"
          message="Opening customer history and enquiries."
          variant="detail"
        />
      ) : null}
      {detailError ? (
        <ERPFormNotice tone="danger" title="Customer unavailable" onDismiss={onDetailErrorClear}>
          {detailError}
        </ERPFormNotice>
      ) : null}

      <dl className="crm-detail-stat-grid">
        <div className="crm-detail-stat">
          <dt>Orders</dt>
          <dd>{selectedTotals.orders || 0}</dd>
        </div>
        <div className="crm-detail-stat">
          <dt>Bookings</dt>
          <dd>{selectedTotals.bookings || 0}</dd>
        </div>
        {canViewFinancials ? (
          <>
            <div className="crm-detail-stat">
              <dt>Retail</dt>
              <dd>{formatMoney(selectedTotals.totalSpent || 0)}</dd>
            </div>
            <div className="crm-detail-stat">
              <dt>Rental</dt>
              <dd>{formatMoney(selectedTotals.totalRented || 0)}</dd>
            </div>
          </>
        ) : null}
      </dl>

      {hasQuickActions ? (
        <nav className="crm-detail-actions" aria-label="Customer actions">
          {canStartBooking ? (
            <Link className="admin-secondary crm-button" to={`/admin/bookings?action=create&customerId=${customer.id}`}>
              Start booking
            </Link>
          ) : null}
          {canStartOrder ? (
            <Link className="admin-secondary crm-button" to={`/admin/orders/new?customerId=${customer.id}`}>
              Start order
            </Link>
          ) : null}
          {customer.phone ? <a className="admin-secondary crm-button" href={`tel:${customer.phone}`}>Call</a> : null}
          {customer.email ? <a className="admin-secondary crm-button" href={`mailto:${customer.email}`}>Email</a> : null}
        </nav>
      ) : null}

      {canEdit ? (
        <form id={formId} className="crm-form" onSubmit={onSave}>
          <CustomerFormFields
            form={detailForm}
            onChange={onFormChange}
            idPrefix={`customer-${customer.id}`}
            showInternalNotes
          />
        </form>
      ) : (
        <section className="crm-detail-block crm-readonly-profile">
          <h3>Contact</h3>
          <p>{customer.contactPersonName || customer.name}</p>
          <p>{customer.phone || "No phone"} · {customer.email || "No email"}</p>
          <p>{[customer.addressLine1, customer.locality, customer.region].filter(Boolean).join(", ") || "No address saved"}</p>
          {customer.ghanaPostGps ? <p>GhanaPost GPS: {customer.ghanaPostGps}</p> : null}
        </section>
      )}

      <div className="crm-detail-grid">
        <CustomerActivityList
          title="Orders"
          emptyText="No orders yet."
          items={detail?.orders?.slice(0, 6) || []}
          keyPrefix="order"
          renderMeta={(order) => ({
            title: order.orderNumber || `Order #${order.id}`,
            subtitle: `${formatDate(order.orderDate)}${order.deliveryMethod ? ` · ${order.deliveryMethod}` : ""}`,
          })}
          renderValue={(order) => canViewFinancials
            ? formatMoney(centsToMoneyAmount(order.total_with_delivery ?? order.total_amount))
            : order.status || "-"}
        />

        <CustomerActivityList
          title="Bookings"
          emptyText="No bookings yet."
          items={detail?.bookings?.slice(0, 6) || []}
          keyPrefix="booking"
          renderMeta={(booking) => ({
            title: `Booking #${booking.id}`,
            subtitle: `${formatDate(booking.eventDate)}${booking.status ? ` · ${booking.status}` : ""}`,
          })}
          renderValue={(booking) => canViewFinancials
            ? formatMoney(centsToMoneyAmount(booking.totalAmount))
            : booking.status || "-"}
        />

        {detail?.permissions?.canViewFinancials ? (
          <CustomerActivityList
            title="Recent payments"
            emptyText="No order payments recorded."
            items={detail?.payments?.slice(0, 6) || []}
            keyPrefix="payment"
            renderMeta={(payment) => ({
              title: payment.transactionReference || `Payment #${payment.id}`,
              subtitle: `${formatDate(payment.paidAt)}${payment.method ? ` · ${String(payment.method).replaceAll("_", " ")}` : ""}`,
            })}
            renderValue={(payment) => formatMoney(centsToMoneyAmount(payment.amountCents))}
          />
        ) : null}

        {detail?.permissions?.canViewInvoices ? (
          <CustomerActivityList
            title="Invoices and receipts"
            emptyText="No linked invoices or receipts."
            items={detail?.invoices?.slice(0, 6) || []}
            keyPrefix="invoice"
            renderMeta={(invoice) => ({
              title: invoice.invoiceNumber || invoice.title || `Document #${invoice.id}`,
              subtitle: `${formatDate(invoice.issueDate)} · ${invoice.documentType || "invoice"}`,
            })}
            renderValue={(invoice) => invoice.paymentStatus || "-"}
          />
        ) : null}

        <CustomerActivityList
          title="Enquiries"
          emptyText="No enquiries yet."
          items={detail?.contactRequests?.slice(0, 6) || []}
          keyPrefix="request"
          renderMeta={(request) => {
            // The website form is not verified (CS-02): say so, and show what it said
            // wherever that differs from this customer's record.
            const differences = getEnquiryDifferences(request, customer);
            const source = isWebsiteEnquiry(request) ? "From website form (unverified)" : "";
            const said = differences.length
              ? `Form said ${differences.map((item) => `${item.label.toLowerCase()} ${item.submitted}`).join(" · ")}`
              : "";
            return {
              title: request.topic || `Enquiry #${request.id}`,
              subtitle: `${formatDate(request.createdAt)}${request.eventDate ? ` · Event ${formatDate(request.eventDate)}` : ""}`,
              note: [source, said].filter(Boolean).join(". "),
            };
          }}
          renderValue={(request) => canEdit ? (
            <SelectField
              value={request.status || "new"}
              onChange={(event) => onRequestStatusChange(request, event.target.value)}
              ariaLabel={`Status of enquiry ${request.id}`}
              disabled={requestStatusSavingId === request.id}
            >
              {CONTACT_REQUEST_STATUS_OPTIONS.map((option) => (
                <option value={option.value} key={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
          ) : request.status || "-"}
        />

        <CustomerActivityList
          title="Follow-up"
          emptyText="No follow-up activity yet."
          items={detail?.activities?.slice(0, 6) || []}
          keyPrefix="activity"
          renderMeta={(activity) => ({
            title: activity.title || activity.type || `Activity #${activity.id}`,
            subtitle: activity.dueAt ? `Due ${formatDate(activity.dueAt)}` : formatDate(activity.createdAt),
          })}
          renderValue={(activity) => canEdit && isOpenFollowUpTask(activity) ? (
            <button
              type="button"
              className="admin-secondary crm-button"
              onClick={() => onCompleteTask(activity)}
              disabled={taskSavingId === activity.id}
              aria-label={`Mark ${activity.title || "follow-up"} done`}
            >
              {taskSavingId === activity.id ? "Saving..." : "Mark done"}
            </button>
          ) : activity.status || "-"}
        />
      </div>
    </ERPDrawer>
  );
}
