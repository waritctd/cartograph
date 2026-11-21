import { ts } from "ts-morph";
import type { Route } from "../result.ts";

/** `units` is how many of this role the file holds. Most roles are one per file. */
export type Classified = { role: string; units: number };

export type Framework = {
  inspect(path: string, source: ts.SourceFile): Classified | null;
  /** Called once every file is inspected, because some facts are package-wide. */
  routes(): Route[];
};

export type FrameworkDefinition = {
  name: string;
  dependency: string;
  create(directories: readonly string[], sources: readonly string[]): Framework;
};

/** Every name a declaration introduces, including through destructuring. */
export function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? bindingNames(element.name) : []));
}

export const prefixOf = (directory: string) => (directory === "." ? "" : `${directory}/`);

/** The deepest package holding this path, so a nested app wins over the workspace root. */
export function locate(path: string, directories: readonly string[]) {
  let directory: string | null = null;
  for (const candidate of directories) {
    if (!path.startsWith(prefixOf(candidate))) continue;
    if (directory === null || prefixOf(candidate).length > prefixOf(directory).length) directory = candidate;
  }
  return directory === null ? null : { directory, relative: path.slice(prefixOf(directory).length) };
}
