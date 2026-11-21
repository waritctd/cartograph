import { ts } from "ts-morph";
import { locate, type Classified, type FrameworkDefinition } from "./framework.ts";

const HOOK_FILE = /(?:^|\/)use[A-Z][^/]*\.[cm]?[jt]sx?$/;

const containsJsx = (node: ts.Node): boolean =>
  ts.isJsxElement(node) ||
  ts.isJsxSelfClosingElement(node) ||
  ts.isJsxFragment(node) ||
  (ts.forEachChild(node, (child) => containsJsx(child) || undefined) ?? false);

/** A component is a file that really contains JSX, not one with a .tsx extension. */
export function reactRole(path: string, source: ts.SourceFile): Classified | null {
  if (HOOK_FILE.test(path)) return { role: "hook", units: 1 };
  return containsJsx(source) ? { role: "component", units: 1 } : null;
}

export const react: FrameworkDefinition = {
  name: "react",
  dependency: "react",
  create: (directories) => ({
    inspect: (path, source) => (locate(path, directories) ? reactRole(path, source) : null),
    // Client-side routers are configured in code, so no pattern is exact from syntax alone.
    routes: () => [],
  }),
};
