// Holidays are calendar days ("2026-12-25"), so they never depend on a clock.
const day = (year, month, date) => new Date(Date.UTC(year, month - 1, date));
const shift = (date, days) => new Date(date.getTime() + days * 86_400_000);
const key = (date) => date.toISOString().slice(0, 10);

const easterSunday = (year) => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return day(year, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
};
const nthWeekday = (year, month, weekday, occurrence) => {
  const first = day(year, month, 1);
  return shift(first, ((weekday - first.getUTCDay() + 7) % 7) + 7 * (occurrence - 1));
};
const lastWeekdayOnOrBefore = (year, month, date, weekday) => {
  const limit = day(year, month, date);
  return shift(limit, -((limit.getUTCDay() - weekday + 7) % 7));
};

const listHolidays = (year) => {
  const easter = easterSunday(year);
  return [
    [day(year, 1, 1), "CA: New Year's Day"],
    [shift(easter, -2), "CA: Good Friday"],
    [lastWeekdayOnOrBefore(year, 5, 24, 1), "CA: Victoria Day"],
    [day(year, 7, 1), "CA: Canada Day"],
    [nthWeekday(year, 9, 1, 1), "CA: Labour Day"],
    [nthWeekday(year, 10, 1, 2), "CA: Thanksgiving"],
    [day(year, 12, 25), "CA: Christmas Day"],
    [day(year, 12, 26), "CA: Boxing Day"],
    [day(year, 1, 1), "GH: New Year's Day"],
    [day(year, 3, 6), "GH: Independence Day"],
    [shift(easter, -2), "GH: Good Friday"],
    [shift(easter, 1), "GH: Easter Monday"],
    [day(year, 5, 1), "GH: May Day"],
    [day(year, 9, 21), "GH: Founders' Day"],
    [nthWeekday(year, 12, 5, 1), "GH: Farmers' Day"],
    [day(year, 12, 25), "GH: Christmas Day"],
    [day(year, 12, 26), "GH: Boxing Day"],
  ];
};

export const getHolidayLabels = (dateKey) =>
  listHolidays(Number(String(dateKey).slice(0, 4)))
    .filter(([date]) => key(date) === dateKey)
    .map(([, label]) => label);
