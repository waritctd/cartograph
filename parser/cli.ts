import { readFileSync, writeFileSync } from "node:fs";
import { parseRepository } from "./parse.ts";
import { IMPORT_KINDS, isParseResult, type ParseResult } from "./result.ts";

const USAGE = "usage: pnpm parse <directory> [--out result.json]\n       pnpm parse --read result.json";

function groupBy<T>(items: readonly T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups].sort((a, b) => b[1].length - a[1].length);
}

function print({ adapter, files, edges, routes, coverage }: ParseResult) {
  const modules = new Set(files.map((file) => file.module));
  console.log(`adapter   ${adapter}`);
  console.log(
    `files     ${coverage.filesFound} found = ${coverage.filesParsed} parsed + ${coverage.filesSkipped} skipped`,
  );
  console.log(`modules   ${modules.size}`);
  console.log(`edges     ${edges.length}`);
  console.log(`routes    ${routes.length}`);
  for (const route of routes) console.log(`  ${route.method.padEnd(8)}${route.path}  ${route.file}`);
  console.log("roles");
  for (const [role, items] of groupBy(files, (file) => file.role ?? "(none)")) {
    console.log(`  ${role}: ${items.length} files, ${items.reduce((sum, file) => sum + file.roleUnits, 0)} units`);
  }

  console.log("\nimports       seen  resolved  external  excluded  unresolved");
  for (const kind of IMPORT_KINDS) {
    const t = coverage.imports[kind];
    console.log(
      `${kind.padEnd(10)}${[t.seen, t.resolved, t.external, t.excluded, t.unresolved]
        .map((n, i) => String(n).padStart(i === 0 ? 7 : i === 4 ? 12 : 10))
        .join("")}`,
    );
  }

  console.log("\nskipped files");
  for (const [reason, items] of groupBy(coverage.skipped, (file) => file.reason)) {
    console.log(`  ${reason}: ${items.length}  e.g. ${items[0].path}`);
  }
  console.log(`ignored directories: ${coverage.ignoredDirectories.join(", ") || "none"}`);

  const excluded = Object.entries(coverage.excluded).filter(([, count]) => count > 0);
  console.log(
    `excluded imports: ${excluded.map(([reason, count]) => `${reason} ${count}`).join(", ") || "none"}`,
  );

  console.log(`\nunresolved imports: ${coverage.unresolved.length}`);
  for (const [reason, items] of groupBy(coverage.unresolved, (item) => item.reason)) {
    console.log(`  ${reason}: ${items.length}`);
    for (const item of items.slice(0, 5)) {
      console.log(`    ${item.file}:${item.line} ${item.kind} ${item.specifier}`);
    }
  }

  if (coverage.configProblems.length > 0) {
    console.log(`\nconfig problems: ${coverage.configProblems.length}`);
    for (const problem of coverage.configProblems.slice(0, 5)) {
      console.log(`  ${problem.path}: ${problem.message}`);
    }
  }
}

function main(args: string[]) {
  if (args[0] === "--read" && args[1] && args.length === 2) {
    const value: unknown = JSON.parse(readFileSync(args[1], "utf8"));
    if (!isParseResult(value)) throw new Error(`${args[1]} does not match the parser output contract`);
    print(value);
    return;
  }

  const hasOut = args[1] === "--out" && args[2] !== undefined && args.length === 3;
  if (!args[0] || args[0].startsWith("--") || (args.length > 1 && !hasOut)) {
    throw new Error(USAGE);
  }
  const result = parseRepository(args[0]);
  print(result);
  if (hasOut) {
    writeFileSync(args[2], `${JSON.stringify(result, null, 2)}\n`);
    console.log(`\nwrote ${args[2]}`);
  }
}

try {
  main(process.argv.slice(2).filter((arg) => arg !== "--"));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
