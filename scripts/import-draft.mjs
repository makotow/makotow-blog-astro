import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import YAML from "yaml";
import { validatePostSource } from "./lib/post-source-contract.mjs";

export function importDraft(args, root = join(import.meta.dirname, "..")) {
  const [slug, flag, ...extra] = args;
  if (
    !slug ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
    (flag !== undefined && flag !== "--write") ||
    extra.length
  ) {
    throw new Error("Usage: node scripts/import-draft.mjs <slug> [--write]");
  }
  const source = join(root, "../article-work", slug, "draft.md");
  const raw = readFileSync(source, "utf8").replaceAll("\r\n", "\n");
  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]+)$/);
  if (!match || !match[2].trim()) throw new Error("Missing metadata or body");
  const data = YAML.parse(match[1]);
  if (
    data?.draft !== true ||
    !/^draft: true$/m.test(match[1]) ||
    data.lang !== "ja" ||
    ![data.title, data.description].every(
      v => typeof v === "string" && v.trim()
    ) ||
    typeof data.pubDatetime !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\+09:00$/.test(
      data.pubDatetime
    ) ||
    !Number.isFinite(Date.parse(data.pubDatetime))
  )
    throw new Error(
      "Expected a Japanese draft with title, description and JST timestamp"
    );
  const relativePath =
    data.pubDatetime.slice(0, 10).replaceAll("-", "/") + "/" + slug + ".md";
  validatePostSource({ relativePath, pubDatetime: data.pubDatetime });
  const dest = join(root, "src/content/posts", relativePath);
  if (existsSync(dest + "x")) throw new Error("Conflicting MDX post");
  if (existsSync(dest)) {
    if (readFileSync(dest, "utf8") !== raw)
      throw new Error("Existing article differs. Review manually: " + dest);
    return `Unchanged ${dest}`;
  }
  if (!flag) return `Would create ${dest}`;
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, raw, { flag: "wx" });
  return `Created ${dest}`;
}

if (import.meta.main) {
  try {
    console.log(importDraft(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
