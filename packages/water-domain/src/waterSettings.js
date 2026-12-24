// Water business settings (RW-10) shared by the API and the Water app.
import { WATER_DEFAULT_CREDIT_TERMS_DAYS } from "./waterPayments.js";

export const WATER_CURRENCY = "GHS";
// Ghana time. Accra is UTC+0 all year, but reports name the zone explicitly.
export const WATER_TIME_ZONE = "Africa/Accra";
export const WATER_MAX_CREDIT_TERMS_DAYS = 365;
export const WATER_MAX_BULK_THRESHOLD = 10000;
export const WATER_PRODUCT_NAME_LENGTH = { min: 2, max: 60 };

// Cash is always offered. MoMo and pay later can be turned off for new orders.
export const WATER_PAYMENT_METHODS = Object.freeze([
  Object.freeze({ value: "cash", label: "Cash", alwaysOn: true }),
  Object.freeze({ value: "momo", label: "MoMo", alwaysOn: false }),
  Object.freeze({ value: "credit", label: "Pay later", alwaysOn: false }),
]);

export const WATER_DEFAULT_SETTINGS = Object.freeze({
  currency: WATER_CURRENCY,
  timeZone: WATER_TIME_ZONE,
  creditTermsDays: WATER_DEFAULT_CREDIT_TERMS_DAYS,
  paymentMethods: Object.freeze({ cash: true, momo: true, credit: true }),
});

export const isWaterPaymentMethodEnabled = (settings, method) =>
  method === "cash" || (settings?.paymentMethods || WATER_DEFAULT_SETTINGS.paymentMethods)[method] !== false;

// The methods a new order can use. An existing order keeps its own method even
// after that method is turned off (pass it as `keep`).
export const getWaterPaymentOptions = (settings, keep = null) => WATER_PAYMENT_METHODS
  .filter((option) => option.value === keep || isWaterPaymentMethodEnabled(settings, option.value))
  .map(({ value, label }) => ({ value, label }));

// The calendar day of a timestamp in Ghana time; date-only values pass through.
export const toWaterBusinessDay = (value) => {
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const time = new Date(text).getTime();
  if (!text || !Number.isFinite(time)) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: WATER_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(time));
  const part = (type) => parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
};
