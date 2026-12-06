// Defaults for new expense folders, kept apart from expenses.js so the database setup (index.js) can use them too.

export const DEFAULT_COLUMNS = [
  { name: "Lead", color: "#64748b" },
  { name: "Onboarded", color: "#2b5fd6" },
  { name: "In Progress", color: "#d97706" },
  { name: "Completed", color: "#16a34a" },
];

// Expense categories for website / web-development projects (colours are the folder colour swatches).
export const DEFAULT_CATEGORIES = [
  { name: "Domain & Hosting", color: "#2b5fd6" },
  { name: "Themes & Plugins", color: "#7c3aed" },
  { name: "Software & Subscriptions", color: "#0f766e" },
  { name: "Design & Stock Assets", color: "#be185d" },
  { name: "Freelancers & Developers", color: "#c2410c" },
  { name: "Content & Copywriting", color: "#65a30d" },
  { name: "SEO & Marketing", color: "#d97706" },
  { name: "APIs & Integrations", color: "#16a34a" },
  { name: "Client Meetings & Travel", color: "#dc2626" },
  { name: "Miscellaneous", color: "#64748b" },
];

// The first release's general-purpose categories. Folders that still have exactly these, all unused,
// are switched to DEFAULT_CATEGORIES once at startup.
export const OLD_DEFAULT_CATEGORY_NAMES = [
  "Travel",
  "Food & Meals",
  "Client Meeting",
  "Software & Tools",
  "Hardware & Equipment",
  "Marketing & Ads",
  "Freelancer / Outsourcing",
  "Office & Misc",
];
