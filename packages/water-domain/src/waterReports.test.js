import assert from "node:assert/strict";
import test from "node:test";
import { buildWaterSummary } from "./waterReporting.js";
import { buildWaterReport, groupWaterReceipts, toWaterReportCsv } from "./waterReports.js";

const products = [{ key: "gwater-15pk", name: "15pk Gwater" }, { key: "sachet-water-30pk", name: "Sachet bag" }];
const line = (id, productKey, totalAmount, extra = {}) => ({
  id, orderId: id, productKey, quantity: 2, totalAmount, discountAmount: 0, paymentMethod: "cash", paymentStatus: "unpaid",
  customerId: 2, customerName: "Ama Mensah", collectedCents: 0, amountPaidCents: 0, balanceDueCents: totalAmount,
  applicationCount: 0, date: "2026-12-10T09:00:00.000Z", dueDate: null, ...extra,
});
// Order 10 holds both products; order 12 is outside the period.
const sales = [
  line(10, "gwater-15pk", 6000, { collectedCents: 6000, amountPaidCents: 6000, balanceDueCents: 0, applicationCount: 1 }),
  line(11, "sachet-water-30pk", 2400, { orderId: 10, paymentMethod: "cash", discountAmount: 100 }),
  line(13, "gwater-15pk", 3000, { orderId: 13, paymentMethod: "credit", customerId: 3, customerName: "Kofi", dueDate: "2026-11-01" }),
  line(14, "gwater-15pk", 1500, { orderId: 14, paymentMethod: "credit", dueDate: "2026-12-30" }),
  line(12, "gwater-15pk", 9000, { date: "2026-11-30T23:30:00.000Z", paymentMethod: "momo" }),
];
const collections = [
  // Receipt 501: 80 received, 60 on order 10, 20 kept as credit.
  { id: 501, saleId: 10, productKey: "gwater-15pk", reference: "WATER-501", method: "Cash", customerId: 2, customerName: "Ama Mensah",
    amountCents: 6000, receiptAmountCents: 8000, cashReceivedCents: 8000, status: "PAID", applicationStatus: "APPLIED", paidAt: "2026-12-11T10:00:00.000Z" },
  // Receipt 502 was corrected: listed, not received.
  { id: 502, saleId: 11, productKey: "sachet-water-30pk", reference: "WATER-502", method: "Cash", customerId: 2, customerName: "Ama Mensah",
    amountCents: 1000, receiptAmountCents: 1000, cashReceivedCents: 0, status: "PAID", applicationStatus: "REVERSED",
    supersededAt: "2026-12-12T00:00:00.000Z", correctionReason: "Wrong amount.", paidAt: "2026-12-11T11:00:00.000Z" },
  // Outside the period.
  { id: 503, saleId: 12, productKey: "gwater-15pk", reference: "-MOMO=1", method: "MoMo", amountCents: 100, receiptAmountCents: 100,
    cashReceivedCents: 100, status: "PAID", applicationStatus: "APPLIED", paidAt: "2026-11-02T10:00:00.000Z", customerName: "=cmd" },
];
const period = { from: "2026-12-01", to: "2026-12-31", today: "2026-12-24" };

test("sales by product totals match the dashboard summary for the same period", () => {
  const report = buildWaterReport("sales", { sales, products }, period);
  const inPeriod = sales.filter((sale) => sale.date >= "2026-12-01");
  const summary = buildWaterSummary({ sales: inPeriod });
  assert.equal(report.totals.salesCents, summary.revenue);
  assert.equal(report.totals.balanceCents, summary.outstandingBalance);
  assert.equal(report.totals.orders, 3, "the order with two products counts once");
  assert.equal(report.totals.packs, null, "packs are never added across products");
  assert.deepEqual(report.rows.map((row) => [row.product, row.orders, row.salesCents, row.discountCents]),
    [["15pk Gwater", 3, 10500, 0], ["Sachet bag", 1, 2400, 100]]);
  assert.equal(report.rows[0].payLaterSalesCents, 4500);
  assert.equal(report.period.basis, "Order date");
});

test("payments received count a receipt's cash once and list a corrected one as zero", () => {
  const report = buildWaterReport("payments", { sales, collections, products }, period);
  assert.deepEqual(report.rows.map((row) => [row.reference, row.receivedCents, row.appliedCents, row.creditCents, row.status]),
    [["WATER-502", 0, 0, 0, "Corrected"], ["WATER-501", 8000, 6000, 2000, "Applied"]]);
  const dashboardCash = buildWaterSummary({ collections: collections.filter((row) => row.paidAt >= "2026-12-01") }).cashCollected;
  assert.equal(report.totals.receivedCents, dashboardCash);
  assert.equal(report.rows[1].orders, "#10 15pk Gwater");
});

test("outstanding ages only orders with a due date, as of today", () => {
  const report = buildWaterReport("outstanding", { sales }, period);
  const ama = report.rows.find((row) => row.customer === "Ama Mensah");
  const kofi = report.rows.find((row) => row.customer === "Kofi");
  assert.equal(kofi.overdue60Cents, 3000, "due 1 Nov, 53 days late on 24 Dec");
  assert.equal(ama.notDueCents, 1500);
  assert.equal(ama.noDueDateCents, 2400 + 9000, "legacy and cash lines are never aged");
  assert.equal(report.totals.balanceCents, sales.reduce((total, sale) => total + sale.balanceDueCents, 0));
  assert.equal(report.period.asOf, "2026-12-24");
  assert.equal(report.columns.some((column) => column.key === "phone"), false, "no phone numbers unless asked");
  const withPhones = buildWaterReport("outstanding", { sales }, { ...period, phones: new Map([[2, "0244000000"]]) });
  assert.equal(withPhones.rows.find((row) => row.customer === "Ama Mensah").phone, "0244000000");
});

test("customer credit adds spendable credit and lists review credit apart", () => {
  const credits = {
    available: [{ customerId: 2, customerName: "Ama Mensah", availableCents: 2000 }, { customerId: 2, customerName: "Ama Mensah", availableCents: 500 }],
    needingReview: [{ customerId: 3, customerName: "Kofi", heldCents: 700 }],
  };
  const report = buildWaterReport("credits", { credits }, period);
  assert.deepEqual(report.rows.map((row) => [row.customer, row.availableCents, row.payments, row.reviewCents]),
    [["Ama Mensah", 2500, 2, 0], ["Kofi", 0, 0, 700]]);
  assert.equal(report.totals.availableCents, 2500);
});

test("CSV amounts are in cedis and text cannot run as a spreadsheet formula", () => {
  const report = buildWaterReport("payments", { sales, collections, products }, { ...period, from: null });
  const csv = toWaterReportCsv(report);
  assert.ok(csv.startsWith("\uFEFFDate,Reference,Customer,Method,Received (GHS),"));
  assert.match(csv, /2026-12-11,WATER-501,Ama Mensah,Cash,80\.00,60\.00,20\.00,Applied,#10 15pk Gwater\r\n/);
  assert.match(csv, /,'-MOMO=1,'=cmd,MoMo,1\.00,/);
  assert.match(csv, /\r\n3 payments,,,,81\.00,61\.00,20\.00,,\r\n$/);
});

test("the shared receipt grouping is the one Payments uses", () => {
  const [latest] = groupWaterReceipts(collections, sales);
  assert.equal(latest.reference, "WATER-502");
});
