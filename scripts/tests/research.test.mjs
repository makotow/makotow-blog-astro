import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { research } from "../research.mjs";
import { importDraft } from "../import-draft.mjs";
import { driveSources, parseSource } from "../lib/research-sources.mjs";

const report = `## X・ブログ候補
### 候補1：並列処理
- 採点　緊急性1、専門適合2、読者有用性2、新規性1
- **推奨用途**: 深掘りブログ
### 候補2：速報
- 推奨用途：Xのみ
## 調査範囲
### 除外
- 推奨用途：ブログ`;
const item = {
  id: "T4",
  title: "並列処理",
  slug: "queue",
  notes: "検証用",
  score: 5,
};
function setup(t) {
  const base = mkdtempSync(join(tmpdir(), "research-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "blog"),
    home = join(base, "research"),
    work = join(base, "article-work"),
    posts = join(root, "src/content/posts/2020/01/01");
  mkdirSync(posts, { recursive: true });
  mkdirSync(join(home, "sources"), { recursive: true });
  const add = (name, data) =>
    writeFileSync(
      join(home, "sources", name),
      typeof data === "string" ? data : JSON.stringify(data)
    );
  const run = (...args) => research(args, root);
  const index = () => readFileSync(join(home, "index.json"), "utf8");
  add("01.json", [item]);
  return { root, home, work, posts, add, run, index };
}
test("extracts only blog suggestions and sums three shared dimensions", () => {
  const [row, ...others] = parseSource(
    "report.md",
    report.replaceAll("\n", "\r\n")
  );
  assert.equal(row.score, 5);
  assert.equal(row.title, item.title);
  assert.deepEqual(others, []);
  assert.equal(
    parseSource("report.md", report.replace("緊急性1", ""))[0].score,
    null
  );
  assert.throws(() => parseSource("bad.md", ""), /Missing/);
});
test("sync merges sources, preserves status, and filters without treating unknown as zero", async t => {
  const { add, run, index } = setup(t);
  add("02.md", report);
  add("03.json", [{ title: "その他" }, { title: "別件", score: 0 }]);
  await run("sync");
  await run("status", "T4", "hold");
  const before = index();
  await run("sync");
  assert.equal(index(), before);
  assert.equal(JSON.parse(await run("show", "T4")).sources.length, 2);
  assert.match(
    await run(
      "list",
      "--status",
      "hold",
      "--query",
      "検証",
      "--min-score",
      "5"
    ),
    /T4\thold\t5/
  );
  assert.match(await run("list", "--min-score", "0"), /Total: 2/);
  assert.match(await run("list", "--status", "candidate"), /Total: 2/);
  await assert.rejects(run("start", "T4"), /Cannot start/);
  await assert.rejects(run("status", "T4", "published"), /Invalid status/);
  await assert.rejects(run("list", "--min-score", "7"), /min-score/);
  await assert.rejects(run("show", "missing"), /Unknown/);
});
test("invalid sources and competing writers leave the existing index intact", async t => {
  const { home, add, run, index } = setup(t);
  await run("sync");
  const before = index();
  add("01.json", [{ ...item, score: 6 }]);
  add("bad.json", [{ ...item, slug: "../escape" }]);
  await assert.rejects(run("sync"), /bad.json/);
  assert.equal(index(), before);
  writeFileSync(join(home, "index.json.lock"), "busy");
  await assert.rejects(run("status", "T4", "hold"), /EEXIST/);
  assert.equal(index(), before);
});
test("start creates private files, keeps notes out of draft, and integrates with import:draft", async t => {
  const { work, root, run } = setup(t);
  await run("sync");
  await assert.rejects(
    run("start", "T4", "--slug", "../escape"),
    /Invalid slug/
  );
  await run("start", "T4");
  const dest = join(work, "queue");
  assert.deepEqual(readdirSync(dest).sort(), [
    "draft.md",
    "outline.md",
    "research.md",
    "review.md",
    "state.md",
  ]);
  assert.match(readFileSync(join(dest, "research.md"), "utf8"), /検証用/);
  const file = join(dest, "draft.md"),
    draft = readFileSync(file, "utf8");
  assert.doesNotMatch(draft, /検証用/);
  assert.throws(
    () => importDraft(["queue", "--write"], root),
    /Missing metadata/
  );
  writeFileSync(
    file,
    draft.replace('description: ""', "description: 概要") + "本文\n"
  );
  await assert.rejects(run("start", "T4", "--slug", "another"), /Cannot start/);
  assert.match(importDraft(["queue", "--write"], root), /^Created/);
  assert.match(await run("list"), /T4\timported/);
  assert.match(await run("show", "T4"), /queue.md/);
});
test("existing work is never overwritten", async t => {
  const { run, work } = setup(t);
  await run("sync");
  mkdirSync(join(work, "queue"), { recursive: true });
  await assert.rejects(run("start", "T4"), /EEXIST/);
  assert.deepEqual(readdirSync(join(work, "queue")), []);
  assert.match(await run("list"), /T4\tcandidate/);
});
test("detects public and future posts using slug or normalized title", async t => {
  const { posts, work, run } = setup(t);
  await run("sync");
  const path = join(posts, "other.mdx");
  writeFileSync(
    path,
    "---\ntitle: 並列 処理！\npubDatetime: 2020-01-01\n---\n"
  );
  assert.match(await run("list"), /T4\tpublished/);
  assert.match(await run("list", "--exclude-published"), /Total: 0/);
  await assert.rejects(run("start", "T4"), /Existing article/);
  assert.ok(!existsSync(work));
  rmSync(path);
  writeFileSync(
    join(posts, "queue.md"),
    "---\ntitle: 改題\npubDatetime: 2099-01-01\n---\n"
  );
  assert.match(await run("list"), /T4\tscheduled/);
});
test("Drive reads dated Markdown only, paginates and fails on download errors", async t => {
  t.mock.property(process, "env", { GOOGLE_DRIVE_ACCESS_TOKEN: "test" });
  const name = "2026-12-30_Codex_毎朝技術トレンド調査レポート.md";
  const pages = [
    {
      files: [{ name: "unrelated.md" }, { name: name.replace("30", "15") }],
      nextPageToken: "next",
    },
    { files: [{ id: "doc", name }] },
  ];
  const request = async url =>
    url.endsWith("alt=media")
      ? new Response(report)
      : Response.json(pages.shift());
  assert.deepEqual(await driveSources("2026-12-29", request), [
    { name, raw: report, url: "https://drive.google.com/open?id=doc" },
  ]);
  await assert.rejects(
    driveSources("2026-12-29", async () => new Response(null, { status: 403 })),
    /403/
  );
});
