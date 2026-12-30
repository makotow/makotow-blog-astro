import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { importDraft } from "../import-draft.mjs";

const slug = "sample-2";
const draft = `---
title: テスト記事
description: 取り込みの確認
pubDatetime: 2024-02-29T00:01:00+09:00
lang: ja
draft: true
tags: [test]
---

本文
`;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "import-draft-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "blog");
  const source = join(dir, "article-work", slug, "draft.md");
  const dest = join(root, "src/content/posts/2024/02/29", slug + ".md");
  mkdirSync(dirname(source), { recursive: true });
  mkdirSync(root);
  return { root, source, dest, run: (...args) => importDraft(args, root) };
}

test("dry run creates no directories and uses the JST date at midnight", t => {
  const { root, source, dest, run } = fixture(t);
  writeFileSync(source, draft);
  assert.equal(run(slug), "Would create " + dest);
  assert.ok(!existsSync(join(root, "src")));
});

test("write preserves the source, normalizes CRLF and is idempotent", t => {
  const { source, dest, run } = fixture(t);
  const windows = draft.replaceAll("\n", "\r\n");
  writeFileSync(source, windows);
  assert.equal(run(slug, "--write"), "Created " + dest);
  assert.equal(run(slug, "--write"), "Unchanged " + dest);
  assert.equal(readFileSync(dest, "utf8"), draft);
  assert.equal(readFileSync(source, "utf8"), windows);
});

for (const extension of [".md", ".mdx"]) {
  test(
    "protects existing " + extension + " articles on dry run and write",
    t => {
      const { source, dest, run } = fixture(t);
      writeFileSync(source, draft);
      mkdirSync(dirname(dest), { recursive: true });
      const existing = dest.replace(/\.md$/, extension);
      writeFileSync(existing, "manual edits");
      const error =
        extension === ".md" ? /Existing article differs/ : /Conflicting MDX/;
      assert.throws(() => run(slug), error);
      assert.throws(() => run(slug, "--write"), error);
      assert.equal(readFileSync(existing, "utf8"), "manual edits");
      if (existing !== dest) assert.ok(!existsSync(dest));
    }
  );
}

test("rejects unsafe slugs, unknown flags and extra arguments before reading", t => {
  const { run } = fixture(t);
  for (const args of [
    [],
    ["../sample"],
    ["a/b"],
    ["A"],
    ["a--b"],
    [slug, "--force"],
    [slug, "--write", "extra"],
  ]) {
    assert.throws(() => run(...args), /Usage/);
  }
  assert.throws(() => run(slug, "--write"), { code: "ENOENT" });
});

test("invalid drafts never create the destination tree", t => {
  const { root, source, run } = fixture(t);
  for (const [input, error] of [
    ["no frontmatter", /Missing metadata/],
    [draft.replace("本文", "  "), /Missing metadata/],
    [draft.replace("draft: true", "draft: false"), /Japanese draft/],
    [draft.replace("draft: true", ""), /Japanese draft/],
    [draft.replace("draft: true", 'draft: "true"'), /Japanese draft/],
    [draft.replace("draft: true", "draft: true\ndraft: false"), /unique/i],
    [draft.replace("lang: ja", "lang: en"), /Japanese draft/],
    [draft.replace("テスト記事", '""'), /Japanese draft/],
    [draft.replace("取り込みの確認", ""), /Japanese draft/],
    [draft.replace("+09:00", "Z"), /Japanese draft/],
    [draft.replace("00:01:00", "24:00:00"), /Japanese draft/],
    [draft.replace("2024", "2025"), /Invalid calendar date/],
  ]) {
    writeFileSync(source, input);
    assert.throws(() => run(slug, "--write"), error, input);
    assert.ok(!existsSync(join(root, "src")));
  }
});
