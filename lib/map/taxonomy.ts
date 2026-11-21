// Plain data with no imports, so a browser component can read the category
// names without pulling the parser into its bundle.

export type RailCategory = { name: string; roles: readonly string[] };

const PLUMBING: readonly RailCategory[] = [
  { name: "Package entries", roles: ["package-entry"] },
  { name: "Config", roles: ["config"] },
  { name: "Tests", roles: ["test"] },
];

const REACT_LAYER: readonly RailCategory[] = [
  { name: "Components", roles: ["component"] },
  { name: "Hooks", roles: ["hook"] },
];

// Reading order, and fixed: routable surfaces, the layers behind them, then plumbing.
const RAILS: Readonly<Record<string, readonly RailCategory[]>> = {
  nextjs: [
    { name: "Page routes", roles: ["page"] },
    { name: "API endpoints", roles: ["route"] },
    { name: "Server actions", roles: ["server-action"] },
    { name: "Metadata routes", roles: ["metadata"] },
    { name: "Parallel and intercepted", roles: ["slot"] },
    { name: "Layouts", roles: ["layout", "template"] },
    { name: "Route states", roles: ["loading", "error", "global-error", "not-found", "default"] },
    { name: "Middleware", roles: ["middleware", "proxy"] },
    { name: "Instrumentation", roles: ["instrumentation"] },
    ...REACT_LAYER,
    ...PLUMBING,
  ],
  nestjs: [
    { name: "Controllers", roles: ["controller"] },
    { name: "Gateways", roles: ["gateway"] },
    { name: "Resolvers", roles: ["resolver"] },
    { name: "Services", roles: ["service"] },
    { name: "Repositories", roles: ["repository"] },
    { name: "Modules", roles: ["module"] },
    { name: "Entities", roles: ["entity"] },
    { name: "DTOs", roles: ["dto"] },
    { name: "Guards", roles: ["guard"] },
    { name: "Interceptors", roles: ["interceptor"] },
    { name: "Pipes", roles: ["pipe"] },
    { name: "Filters", roles: ["filter"] },
    { name: "Middleware", roles: ["middleware"] },
    { name: "Strategies", roles: ["strategy"] },
    { name: "Decorators", roles: ["decorator"] },
    ...PLUMBING,
  ],
  express: [
    { name: "Routers", roles: ["router"] },
    { name: "Controllers", roles: ["controller"] },
    { name: "Middleware", roles: ["middleware"] },
    { name: "Services", roles: ["service"] },
    { name: "Repositories", roles: ["repository"] },
    { name: "Models", roles: ["model"] },
    { name: "Validators", roles: ["validator"] },
    ...PLUMBING,
  ],
  react: [...REACT_LAYER, ...PLUMBING],
};

/** All a model may call a file. Never a role that decides routes or entry points. */
export const AI_ROLES = ["service", "repository", "model", "util", "config", "component", "hook"] as const;
export const isAiRole = (value: unknown): value is (typeof AI_ROLES)[number] =>
  AI_ROLES.some((role) => role === value);

export const railFor = (adapter: string) => RAILS[adapter] ?? PLUMBING;

/** Files a tool or framework loads by itself, so having no importer is expected. */
export const ENTRY_ROLES: ReadonlySet<string> = new Set([
  "page",
  "route",
  "slot",
  "metadata",
  "layout",
  "template",
  "loading",
  "error",
  "global-error",
  "not-found",
  "default",
  "middleware",
  "proxy",
  "instrumentation",
  "package-entry",
  "config",
  "test",
]);
