/** Sub-pages with their own address, shown in the module's submenu. */
const MODULE_PAGES = {
  clients: [
    { label: "All clients", to: "/clients" },
    { label: "Enquiries", to: "/clients/enquiries" },
    { label: "Match records", to: "/clients/match" },
  ],
  finance: [
    { label: "Overview", to: "/finance" },
    { label: "Invoices", to: "/finance/invoices" },
  ],
  settings: [
    { label: "General", to: "/settings" },
    { label: "Organisations", to: "/settings/organisations" },
    { label: "Users & permissions", to: "/settings/users" },
    { label: "Notifications", to: "/settings/notifications" },
    { label: "Modules", to: "/settings/modules" },
  ],
};

export const getModulePages = (moduleKey) => MODULE_PAGES[moduleKey] ?? [];
