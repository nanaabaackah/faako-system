// Page content, kept as plain data so the editor can manage it later.

export const SERVICES = [
  'Business analysis and requirements definition',
  'Business process mapping and automation',
  'ERP implementation and customization',
  'Digital experience strategy (web + intranet + client workflows)',
  'Frontend product development',
  'API integrations and reporting systems',
  'UX audits, content refinement, and SEO improvements',
];

export const STACK_COLUMNS = [
  ['React', 'Vue 3', 'JavaScript', 'Tailwind CSS', 'HTML/CSS', 'Node.js'],
  ['Express', 'PostgreSQL', 'Prisma', 'REST APIs', 'Python', 'QWeb/XML'],
];

export const BLOG_POSTS = [
  'Shipping ERP changes without stalling operations',
  'Building Smarter Workflows with Odoo',
  'Launching a Live Kids Party Shop + Rental Portal ERP',
  'Rebuilding a Company Intranet',
];

export const PROJECTS = [
  { label: 'Kids Party Shop + Rental Portal ERP (Storefront, CRM, POS, Bookings, Inventory, Finance, Analytics)', href: '/projects/kids-party-shop-rental' },
  { label: 'Development Operations System (Projects, Proposals, Rent, Finance, Appointments, System Health)', href: '/projects/development-tracker' },
  { label: 'Odoo ERP Customization', href: '/projects/odoo' },
  { label: 'Intranet Website Redesign (including Internal Learning System)', href: '/projects/reconstruction' },
];

export const SKILLS = [
  'Business process analysis, requirements gathering, and workflow design',
  'Process automation discovery and implementation planning',
  'Stakeholder alignment, acceptance criteria, and UAT coordination',
  'Digital product strategy across website, intranet, ERP, and client workflows',
  'Workflow mapping and operational process optimization',
  'Rollout enablement, onboarding, and team training',
  'UX audits, accessibility reviews, and design-system consistency',
  'SEO optimization, content refinement, and lead-focused improvements',
  'Analytics reporting, KPI tracking, and data-informed iteration',
  'Documentation automation, QA planning, and delivery coordination',
  'Cross-functional stakeholder collaboration and change management',
  'Odoo.sh and Odoo Studio administration',
];

export const CERTIFICATES = [
  'Web Development with HTML, CSS, JavaScript',
  'Developing Front-End Apps with React',
  'Developing Back-End Apps with Node.js and Express',
  'Python for Data Science, AI & Development',
  'Database Management Essentials',
  'Developing AI Applications with Python and Flask',
];

export const EDUCATION = [
"Trent university",
" Bachelor of Arts Honours (BAH)",
" Business and Computer Science",
];

export const ABOUT_CLARITY = {
  leftLines: ['Blah!', 'blah!', 'blah!'],
  rightTop: 'What does',
  rightBottom: 'this mean?',
  centerLine: ['I make digital experiences easy',
              'With a lot of knowledge and yes, AI.'],
};

// Rows name the list they show (contentList, sideList), so each list is written once.
export const ABOUT_ROWS = [
  {
    label: 'Bio',
    content:
      'Business Analyst and Product Engineer. I turn operational needs into clear requirements, automated workflows, and reliable digital systems.',
    sideTitle: 'Services',
    sideType: 'list',
    sideList: 'services',
  },
  {
    label: 'Currently',
    content:
      'Working as a Business Analyst at MTN Ghana, with a current focus on analyzing and automating business processes.',
    sideTitle: 'Stack',
    sideType: 'stack',
    sideList: 'stackColumns',
  },
  {
    label: 'Formerly',
    content: [
      'IT Technician & Front-End Developer, IBW Surveyors Ltd (Oct 2024 - Jul 2025)',
      'Digital Experience Lead, ERP Systems Manager, and Research Administrator, IN Engineering + Surveying Ltd (Sep 2022 - Oct 2024)',
    ],
    contentType: 'list',
  },
  {
    label: 'Projects',
    contentList: 'projects',
    contentType: 'projectLinks',
  },
  {
    label: 'Skills',
    contentList: 'skills',
    contentType: 'list',
  },
  {
    label: 'Blog Posts',
    contentList: 'blogPosts',
    contentType: 'links',
  },
  {
    label: 'Certificates',
    contentList: 'certificates',
    contentType: 'list',
  },
  {
    label: 'Education',
    contentList: 'education',
    contentType: 'list',
  },
];
