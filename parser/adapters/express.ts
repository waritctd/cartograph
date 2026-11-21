import { locate, type FrameworkDefinition } from "./framework.ts";

// Real repositories use both spellings, so each is listed rather than stemmed.
const ROLE_BY_FOLDER: ReadonlyMap<string, string> = new Map([
  ["route", "router"],
  ["routes", "router"],
  ["router", "router"],
  ["routers", "router"],
  ["controller", "controller"],
  ["controllers", "controller"],
  ["middleware", "middleware"],
  ["middlewares", "middleware"],
  ["service", "service"],
  ["services", "service"],
  ["repository", "repository"],
  ["repositories", "repository"],
  ["model", "model"],
  ["models", "model"],
  ["validator", "validator"],
  ["validators", "validator"],
  ["validation", "validator"],
  ["validations", "validator"],
]);

export const express: FrameworkDefinition = {
  name: "express",
  dependency: "express",
  create: (directories) => ({
    inspect(path) {
      const location = locate(path, directories);
      if (!location) return null;
      // The nearest folder wins, so `routes/models/a.js` is a model.
      const folders = location.relative.split("/").slice(0, -1).reverse();
      const role = folders.map((folder) => ROLE_BY_FOLDER.get(folder)).find(Boolean);
      return role ? { role, units: 1 } : null;
    },
    // Routes are assembled at runtime from routers and middleware, so none is exact.
    routes: () => [],
  }),
};
