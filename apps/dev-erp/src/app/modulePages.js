/** Sub-pages with their own address, shown in the module's submenu. */
const MODULE_PAGES = {
  clients: [
    { label: "All clients", to: "/clients" },
    { label: "Enquiries", to: "/clients/enquiries" },
    { label: "Match records", to: "/clients/match" },
  ],
  portfolio: [
    { label: "Overview", to: "/portfolio" },
    { label: "Profile", to: "/portfolio/profile" },
    { label: "Experience & Skills", to: "/portfolio/experience" },
    { label: "Projects & Case Studies", to: "/portfolio/projects" },
    { label: "Articles", to: "/portfolio/articles" },
    { label: "Media & Documents", to: "/portfolio/media" },
  ],
  finance: [
    { label: "Overview", to: "/finance" },
    { label: "Invoices", to: "/finance/invoices" },
    { label: "Payments", to: "/finance/payments" },
    { label: "Expenses", to: "/finance/expenses" },
    { label: "Transactions", to: "/finance/transactions" },
    { label: "Reports", to: "/finance/reports" },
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
