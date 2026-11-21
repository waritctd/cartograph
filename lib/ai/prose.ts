// Renders the three permitted formats. Anything else a model emits is reduced
// to plain text, so a stray marker can never reach the screen.

export type Inline = { kind: "text" | "code" | "path"; text: string; bold: boolean };
export type Block = { kind: "paragraph"; inlines: Inline[] } | { kind: "bullets"; items: Inline[][] };

const SPAN = /`([^`\n]+)`|\*\*(.+?)\*\*/g;
const WORD = /[^\s,;:"'<>]+/g;
const BULLET = /^\s*[-*•]\s+/;

/** Finds real repository paths in plain text. Brackets are legal in paths, so edges are trimmed only until one matches. */
function linkPaths(text: string, bold: boolean, isPath: (path: string) => boolean): Inline[] {
  const out: Inline[] = [];
  let cursor = 0;
  const plain = (end: number) => {
    const value = text.slice(cursor, end).replace(/[*`]/g, "");
    if (value) out.push({ kind: "text", text: value, bold });
  };
  for (const match of text.matchAll(WORD)) {
    let start = match.index;
    let end = start + match[0].length;
    while (start < end && !isPath(text.slice(start, end)) && /[.)\]!?]/.test(text[end - 1])) end -= 1;
    while (start < end && !isPath(text.slice(start, end)) && /[([]/.test(text[start])) start += 1;
    const candidate = text.slice(start, end);
    if (!isPath(candidate)) continue;
    plain(start);
    out.push({ kind: "path", text: candidate, bold });
    cursor = end;
  }
  plain(text.length);
  return out;
}

function parseInline(text: string, bold: boolean, isPath: (path: string) => boolean): Inline[] {
  const out: Inline[] = [];
  let cursor = 0;
  for (const match of text.matchAll(SPAN)) {
    out.push(...linkPaths(text.slice(cursor, match.index), bold, isPath));
    if (match[1] !== undefined) {
      const code = match[1].trim();
      out.push({ kind: isPath(code) ? "path" : "code", text: code, bold });
    } else {
      out.push(...parseInline(match[2], true, isPath));
    }
    cursor = match.index + match[0].length;
  }
  out.push(...linkPaths(text.slice(cursor), bold, isPath));
  return out;
}

export function parseProse(source: string, isPath: (path: string) => boolean): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", inlines: parseInline(paragraph.join(" "), false, isPath) });
    paragraph = [];
  };

  for (const raw of source.split("\n")) {
    const line = raw.replace(/^\s*#{1,6}\s+/, "").trim();
    if (!line) {
      flush();
    } else if (BULLET.test(raw)) {
      flush();
      const item = parseInline(raw.replace(BULLET, "").trim(), false, isPath);
      const last = blocks.at(-1);
      if (last?.kind === "bullets") last.items.push(item);
      else blocks.push({ kind: "bullets", items: [item] });
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}
