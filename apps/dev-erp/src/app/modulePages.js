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
    { label: "Organisation", to: "/settings/organisation" },
    { label: "Finance", to: "/settings/finance" },
    { label: "Appointments", to: "/settings/appointments" },
    { label: "Notifications", to: "/settings/notifications" },
    { label: "Integrations", to: "/settings/integrations" },
    { label: "Modules", to: "/settings/modules" },
    { label: "Users & permissions", to: "/settings/users" },
    { label: "All organisations", to: "/settings/organisations" },
  ],
};

export const getModulePages = (moduleKey) => MODULE_PAGES[moduleKey] ?? [];
