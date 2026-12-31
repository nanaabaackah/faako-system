// Page content, kept as plain data so the editor can manage it later.

export const stats = [
  { value: '80%', label: 'Workflow automation across custom ERP delivery' },
  { value: '90%', label: 'Team adoption after rollout and onboarding' },
  { value: '200+', label: 'Projects supported across research + operations' },
  { value: '20+', label: 'Team members enabled through docs and office hours' },
];

export const experience = [
  {
    role: 'Business Analyst',
    company: 'MTN Ghana',
    meta: 'Accra, Ghana · 2026 to Present',
    highlights: [
      'Analyze current-state business processes and identify practical opportunities for automation.',
      'Translate operational needs into clear requirements, workflow definitions, and implementation priorities.',
      'Work with business and technical stakeholders to align process changes with reliable system behavior.',
      'Support validation and adoption so automated workflows remain usable, traceable, and sustainable.',
    ],
  },
  {
    role: 'IT Technician & Front-End Developer',
    company: 'IBW Surveyors Ltd',
    meta: 'Remote · Oct 2024 to Jul 2025',
    highlights: [
      'Rebuilt internal portals with responsive UI patterns and clearer navigation.',
      'Delivered reporting workflows using BigQuery, Looker Studio, and SQL Server.',
      'Automated onboarding + document routing flows to reduce manual effort.',
      'Improved security coordination with MSP partners and reduced downtime.',
    ],
  },
  {
    role: 'Digital Experience Lead & ERP Systems Manager',
    company: 'IN Engineering + Surveying Ltd',
    meta: 'Hybrid · Sep 2022 to Oct 2024',
    highlights: [
      'Improved the company\'s full digital touchpoint ecosystem (website, intranet, ERP, client workflows), ensuring consistency, performance, and improved engagement across platforms.',
      'Conducted UX audits, refreshed content strategy, and implemented SEO improvements that increased lead generation by 10%.',
      'Managed analytics reporting and monitored user behavior to guide UI changes and workflow optimization.',
      'Led end-to-end Odoo ERP deployment and customization across five departments.',
      'Built custom modules with Python, JavaScript, QWeb, and XML for operations + finance.',
    ],
  },
];

export const projectHighlights = [
  {
    name: 'Kids Party Shop + Rental Portal ERP',
    stack: 'React/Vite · Express · Prisma · PostgreSQL',
    summary:
      'Live storefront and role-aware ERP for CRM intake, POS, orders, bookings, inventory, finance, fulfillment, workforce workflows, and operational analytics.',
    image: '/imgs/projects/dashboard-case.png',
    href: '/projects/kids-party-shop-rental',
  },
  {
    name: 'Faako Platform Foundation',
    stack: 'React/Vite · Express · Shared Platform Packages',
    summary:
      'Public brand and onboarding surfaces backed by an API foundation and a shared ERP shell for future operational modules.',
    image: '/imgs/projects/erp-case.png',
    href: 'https://faako.nanaabaackah.com',
    external: true,
  },
  {
    name: 'Development Operations System',
    stack: 'React · Express · Prisma · PostgreSQL',
    summary:
      'Internal ERP for projects and tasks, proposals, intake review, rent, finance, appointments, reporting, access control, automation, audit activity, and system health.',
    image: '/imgs/10.png',
    href: '/projects/development-tracker',
  },
];

export const skillGroups = [
  {
    title: 'Business Analysis + Automation',
    items: [
      'Business process analysis',
      'Requirements gathering',
      'Process mapping',
      'Workflow automation',
      'Acceptance criteria',
      'UAT coordination',
      'Stakeholder alignment',
    ],
  },
  {
    title: 'Frontend + UX',
    items: ['React', 'Vue 3', 'Tailwind CSS', 'HTML/CSS', 'Figma', 'Accessibility', 'Design systems'],
  },
  {
    title: 'Backend + Data',
    items: ['Node.js', 'Express', 'PostgreSQL', 'Prisma', 'REST APIs', 'ETL', 'SQL reporting'],
  },
  {
    title: 'ERP + Product Ops',
    items: ['Odoo.sh', 'Odoo Studio', 'Operational workflows', 'Rollout enablement', 'QA planning', 'Analytics'],
  },
  {
    title: 'AI + Delivery',
    items: ['Prompt engineering', 'LLM-assisted prototyping', 'Documentation automation', 'Testing support'],
  },
];

export const certifications = [
  'Web Development with HTML, CSS, JavaScript',
  'Developing Front-End Apps with React',
  'Developing Back-End Apps with Node.js and Express',
  'Python for Data Science, AI & Development',
  'Database Management Essentials',
  'Developing AI Applications with Python and Flask',
];

export const resumeMeta = [
  { label: 'Location', value: 'Accra, Ghana' },
  { label: 'Current role', value: 'Business Analyst at MTN Ghana' },
  { label: 'Focus', value: 'Business-process automation, ERP, and product engineering' },
];
