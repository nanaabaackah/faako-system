// Page content, kept as plain data so the editor can manage it later.

export const EXPERIENCE_START_YEAR = 2022;

export const EXPERIENCE_START_MONTH_INDEX = 8; // September (0-indexed)

export const HERO_TITLE = "Hi, I'm Nana Aba Ackah";

export const HERO_SUBTITLE = 'Business Analyst & Product Engineer';

export const BLURB_TITLE =
  'i am Nana Aba Ackah, a Business Analyst and Product Engineer improving how teams work through process analysis, automation, and reliable digital systems.';

export const BLURB_BODY =
  'i translate business needs into clearer workflows, practical requirements, and ERP or SaaS solutions that reduce manual work and support confident delivery.';

export const PORTRAIT_IMAGE = '/imgs/IMG_6668.JPG';

export const STATS_HEADLINE = 'Driving measurable growth and engagement through thoughtful product design and engineering.';

export const STATS_INTRO =
  'Every product I build starts with user goals, then translates them into clear flows and reliable systems with measurable business impact.';

export const STATS = [
  {
    dynamicValue: 'experience',
    label: 'Years of experience',
  },
  {
    value: '80%',
    label: 'Workflow Automation Gains',
  },
  {
    value: '90%',
    label: 'Adoption within the first 3 months',
  },
  {
    dynamicValue: 'organizations',
    label: 'Live Systems in Production',
  },
];

export const SERVICES = [
  {
    number: '01',
    title: 'ERP-Backed Product Development',
    description:
      'I build full-stack platforms that connect bookings, inventory, payments, and operations into one reliable workflow.',
    icon: 'HiOutlineMap',
  },
  {
    number: '02',
    title: 'Odoo Automation & Customization',
    description:
      'I customize Odoo modules and automate cross-team processes using Python, XML, and QWeb to reduce repetitive manual work.',
    icon: 'HiOutlineSwatch',
  },
  {
    number: '03',
    title: 'Operational UX & Frontend Systems',
    description:
      'I design and ship task-first interfaces that improve adoption, speed up onboarding, and support day-to-day execution.',
    icon: 'HiOutlineCubeTransparent',
  },
  {
    number: '04',
    title: 'Business Process Analysis & Automation',
    description:
      'I map current workflows, define requirements and acceptance criteria, and help teams automate repeatable processes with clear ownership and controls.',
    icon: 'HiOutlineCircleStack',
  },
];

export const EXPERIENCE_TIMELINE = [
  {
    company: 'MTN Ghana',
    role: 'Business Analyst',
    summary:
      'Analyze business processes, clarify requirements, and help automate repeatable workflows so teams can reduce manual effort and operate more consistently.',
    date: '2026 - Present',
  },
  {
    company: 'IBW Surveyors Ltd',
    role: 'IT Technician & Front-End Developer',
    summary:
      'Rebuilt internal portals, delivered reporting workflows with BigQuery and Looker Studio, and automated onboarding and document routing.',
    date: 'Oct 2024 - Jul 2025',
  },
  {
    company: 'IN Engineering + Surveying Ltd',
    role: 'ERP Systems Manager',
    summary:
      'Led Odoo ERP rollout across five departments and shipped custom operations and finance workflows using Python, JavaScript, QWeb, and XML.',
    date: 'Sep 2022 - Oct 2024',
  },
  {
    company: 'IN Engineering + Surveying Ltd',
    role: 'Digital Experience Lead',
    summary:
      'Improved the full digital touchpoint ecosystem across website, intranet, ERP, and client workflows while driving UX, SEO, and engagement improvements.',
    date: 'Sep 2022 - Oct 2024',
  },
  {
    company: 'IN Engineering + Surveying Ltd',
    role: 'Research Administrator',
    summary:
      'Supported research operations, reporting, and documentation workflows to improve team visibility and decision-making.',
    date: 'Sep 2022 - Oct 2024',
  },
];

export const SKILL_LOGOS = [
  { label: 'React', icon: 'SiReact' },
  { label: 'Vue 3', icon: 'SiVuedotjs' },
  { label: 'Tailwind CSS', icon: 'SiTailwindcss' },
  { label: 'HTML', icon: 'SiHtml5' },
  { label: 'CSS', icon: 'FaCss3Alt' },
  { label: 'Figma', icon: 'SiFigma' },
  { label: 'Node.js', icon: 'SiNodedotjs' },
  { label: 'Express', icon: 'SiExpress' },
  { label: 'PostgreSQL', icon: 'SiPostgresql' },
  { label: 'Prisma', icon: 'SiPrisma' },
  { label: 'Odoo', icon: 'SiOdoo' },
  { label: 'Python', icon: 'SiPython' },
  { label: 'JavaScript', icon: 'SiJavascript' },
  { label: 'OpenAI', icon: 'SiOpenai' },
];

export const HOME_PROJECTS = [
  {
    title: 'Kids Party Shop + Rental Portal ERP',
    summary:
      'Live storefront and operations ERP spanning CRM intake, POS, orders, bookings, inventory, finance, fulfillment, role-aware workflows, and decision-ready dashboard analytics.',
    stack: 'React · Vite · Express · Prisma · PostgreSQL',
    category: 'Website + ERP Portal',
    href: '/projects/kids-party-shop-rental',
    image: '/imgs/mockups/reebs/REEBS_4.png',
    cta: 'View case study',
  },
  {
    title: 'Odoo ERP Customization',
    summary: 'Automated cross-department workflows with Python, QWeb, and XML.',
    stack: 'Python · Odoo · QWeb · XML',
    category: 'ERP',
    href: '/projects/odoo',
    image: '/imgs/mockups/ineng/INENG_8.png',
    cta: 'View project',
  },
  {
    title: 'Intranet Website Redesign',
    summary:
      'Merged intranet redesign and learning portal into one simpler, accessibility-first internal platform.',
    stack: 'Google Sites · HTML/CSS · Figma',
    category: 'Intranet',
    href: '/projects/reconstruction',
    image: '/imgs/mockups/ibw/IBW_5.png',
    cta: 'View project',
  },
  {
    title: 'Development Operations System',
    summary:
      'Dev ERP workspace covering projects and tasks, proposals, intake review, rent, finance, appointments, reporting, access control, automation, audit activity, and system health.',
    stack: 'React · Express · Prisma · PostgreSQL',
    category: 'Dev ERP',
    href: '/projects/development-tracker',
    image: '/imgs/mockups/dev/DEV_6.png',
    cta: 'View case study',
  },
];
