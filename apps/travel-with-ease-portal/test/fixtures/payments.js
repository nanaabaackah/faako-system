import { LEDGER_KINDS, REVERSIBLE, assertFeeTerms, feeTermsSchema, ledgerChange, ledgerSchemas, paymentSummary } from "../../../travel-with-ease-api/src/travel-plans/payment-rules.js";

// Planning-fee ledger for the local demo, in memory, using the API's own rules.
// Travel Packs start with agreed terms and the fee paid, like the earlier
// static reply; changes stay in the tab.
const routes = { payments: "payment", "payment-reversals": "reversal", "payment-refunds": "refund" };
const normalised = reference => reference?.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "") || null;

export function createPaymentsFixture({ session, fail, copy, plans, timestamp }) {
  const ledgers = new Map();
  // Credit emails are only recorded here; the demo never sends email.
  const notices = new Map();
  const recipient = { name: "Ama Demo", email: "ama.demo@example.test" };
  const need = () => { if (!session.user.permissions.includes("plans.approve")) fail(403, "Payment confirmation requires Owner or Superadmin."); };
  const ledger = reference => {
    if (!plans.has(reference)) fail(404, "Demo travel plan not found.");
    if (plans.get(reference).stage !== "pack") fail(409, "Payment tracking is available for travel packs.");
    if (!ledgers.has(reference)) ledgers.set(reference, {
      terms: { version: 1, currency: "USD", fee_minor: 10000, deposit_minor: 5000 },
      entries: [{ id: "demo-payment-" + reference, kind: "payment", amount_minor: 10000, currency: "USD", reverses_id: null, payment_reference: "DEMO-" + reference.slice(-4), received_date: timestamp.slice(0, 10), note: null, created_at: timestamp }],
    });
    return ledgers.get(reference);
  };
  const net = entries => entries.reduce((total, entry) => total + (entry.kind === "payment" || entry.kind === "refund_reversal" ? entry.amount_minor : -entry.amount_minor), 0);
  const summary = state => paymentSummary(state.terms, net(state.entries));
  const reversed = (state, entry) => state.entries.some(item => item.reverses_id === entry.id);
  const noticeBlocker = reference => {
    if (!session.user.permissions.includes("plans.approve")) return "Only an Owner or Superadmin can email the client about credit.";
    if (!(summary(ledger(reference)).overpaidMinor > 0)) return "There is no unresolved credit to tell the client about.";
    const last = (notices.get(reference) || [])[0];
    if (last && Date.now() - Date.parse(last.sentAt) < 10 * 60_000) return "The credit email was sent in the last 10 minutes. Wait before sending it again.";
    return null;
  };
  return {
    // Dashboard "Credit to resolve": only ledgers staff have overpaid in this demo session.
    credit() {
      return [...ledgers].filter(([reference]) => plans.has(reference) && plans.get(reference).status !== "archived")
        .map(([reference, state]) => ({ reference, state, overpaid: summary(state).overpaidMinor }))
        .filter(item => item.overpaid > 0)
        .map(({ reference, state, overpaid }) => {
          const plan = { ...plans.get(reference) };
          delete plan.body; delete plan.revisions;
          return { ...plan, currency: state.terms.currency, creditMinor: overpaid };
        });
    },
    get(url) {
      const noticeMatch = url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/overpayment-notices$/);
      if (noticeMatch) {
        const items = notices.get(noticeMatch[1]) || [];
        const reason = noticeBlocker(noticeMatch[1]);
        return copy({ canSend: !reason, unavailableReason: reason, recipient, items });
      }
      const match = url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/payments$/);
      if (!match) return undefined;
      const state = ledger(match[1]);
      const history = [...state.entries].reverse().map(entry => ({ ...entry, reversed: reversed(state, entry) }));
      return copy({ ...summary(state), history, hasMore: false });
    },
    post(path, json) {
      const noticeMatch = path.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/overpayment-notices$/);
      if (noticeMatch) {
        need();
        const items = notices.get(noticeMatch[1]) || [];
        const replay = items.find(item => item.id === json?.idempotencyKey);
        if (replay) return copy(replay);
        const reason = noticeBlocker(noticeMatch[1]);
        if (reason) fail(/minutes/.test(reason) ? 429 : 409, reason);
        const state = summary(ledger(noticeMatch[1]));
        const notice = { id: json.idempotencyKey, sentAt: new Date().toISOString(), sentBy: session.user.displayName || "Demo Owner", currency: state.currency, creditMinor: state.overpaidMinor, deliveryStatus: "sent", emailStatus: "delivered" };
        notices.set(noticeMatch[1], [notice, ...items]);
        return copy(notice);
      }
      const match = path.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/(payment-terms|payments|payment-reversals|payment-refunds)$/);
      if (!match) return undefined;
      need();
      const state = ledger(match[1]), current = summary(state);
      if (match[2] === "payment-terms") {
        const value = feeTermsSchema.parse(json);
        if (value.expectedVersion !== current.version) fail(409, "Payment terms changed. Reload before continuing.");
        assertFeeTerms(value, current);
        state.terms = { version: current.version + 1, currency: state.terms.currency, fee_minor: value.feeMinor, deposit_minor: value.depositMinor };
        return copy(summary(state));
      }
      const kind = routes[match[2]];
      if (!LEDGER_KINDS.includes(kind)) fail(400, "Invalid payment action.");
      const value = ledgerSchemas[kind].parse(json);
      if (state.entries.some(entry => entry.id === value.operationId)) return copy(current);
      if (value.expectedVersion !== current.version) fail(409, "Set or reload payment terms before continuing.");
      const original = kind === "reversal" ? state.entries.find(entry => entry.id === value.paymentId && entry.kind in REVERSIBLE && !reversed(state, entry)) : null;
      const change = ledgerChange(kind, value, current, original && { kind: original.kind, amountMinor: original.amount_minor });
      const key = kind === "payment" && normalised(value.paymentReference);
      const live = [...ledgers.values()].flatMap(other => other.entries.filter(entry => entry.kind === "payment" && !reversed(other, entry)));
      if (key && live.some(entry => normalised(entry.payment_reference) === key)) fail(409, "This payment reference is already recorded. Check the statement before recording it again.");
      state.entries.push({ id: value.operationId, kind: original ? REVERSIBLE[original.kind] : kind, amount_minor: Math.abs(change), currency: state.terms.currency, reverses_id: value.paymentId ?? null,
        payment_reference: value.paymentReference ?? null, received_date: value.receivedDate, note: value.note ?? null, created_at: new Date().toISOString() });
      return copy(summary(state));
    },
  };
}
