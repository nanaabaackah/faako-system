// The site's editable content, in the shared format (@faako/validation/portfolio-content).
// site-content.json in the repository is the fallback. When publishing is set up, each
// build replaces it with the snapshot published from Dev ERP
// (scripts/use-published-content.mjs) before Astro runs.
import content from './site-content.json' with { type: 'json' };

export default content;
