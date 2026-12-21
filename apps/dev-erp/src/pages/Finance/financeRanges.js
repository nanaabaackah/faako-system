export const FINANCE_RANGES = [
  { value: "all", label: "All time" },
  { value: "mtd", label: "This month" },
  { value: "weekly", label: "This week" },
  { value: "monthly", label: "Last 30 days" },
  { value: "quarterly", label: "This quarter" },
  { value: "yearly", label: "This year" },
];

export const getRangeLabel = (value) => FINANCE_RANGES.find((range) => range.value === value)?.label ?? "All time";
