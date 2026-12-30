import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const normalize = value =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, "");
export const validSlug = value =>
  typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

function parseReport(raw) {
  const section = raw
    .replaceAll("\r\n", "\n")
    .split(/^##[ \t]+X・ブログ候補[ \t]*$/m)[1]
    ?.split(/^## /m)[0];
  if (!section) throw new Error("Missing ## X・ブログ候補");
  const result = [];
  for (const part of section.split(/^### +/m).slice(1)) {
    const [heading, ...lines] = part.split("\n");
    const notes = lines.join("\n").trim();
    if (!/^[-* ]*推奨用途.*ブログ/m.test(notes)) continue;
    const title = heading.replace(/^候補\s*\d+[.：:　 ]+/, "").trim();
    const scores = ["緊急性", "専門適合", "読者有用性"].map(
      label =>
        notes
          .normalize("NFKC")
          .match(new RegExp(label + "[ *:]*([012])(?![0-9])"))?.[1]
    );
    const score = scores.includes(undefined)
      ? null
      : scores.reduce((sum, n) => sum + Number(n), 0);
    result.push({ title, notes, score });
  }
  return result;
}

export function parseSource(name, raw) {
  const rows = name.endsWith(".json") ? JSON.parse(raw) : parseReport(raw);
  if (!Array.isArray(rows)) throw new Error("Expected a JSON array");
  return rows.map(({ title, id, slug, score = null, notes = "", url }) => {
    if (
      typeof title !== "string" ||
      !normalize(title) ||
      /[\r\n]/.test(title) ||
      typeof notes !== "string" ||
      (id !== undefined &&
        (typeof id !== "string" ||
          !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(id))) ||
      (slug !== undefined && !validSlug(slug)) ||
      (score !== null &&
        (!Number.isInteger(score) || score < 0 || score > 6)) ||
      (url !== undefined &&
        (typeof url !== "string" || !/^https:\/\/\S+$/.test(url)))
    )
      throw new Error("Invalid candidate: " + title);
    const key =
      id ??
      "R-" +
        createHash("sha256")
          .update(normalize(title))
          .digest("hex")
          .slice(0, 10);
    return { id: key, title, slug, score, notes, url };
  });
}

export function localSources(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(file => file.isFile() && /\.(md|json)$/.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name }) => ({ name, raw: readFileSync(join(dir, name), "utf8") }));
}

// Read only Markdown reports. Never persist the bearer token or follow links in reports.
export async function driveSources(since, request = fetch) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(since) ||
    new Date(since).toISOString().slice(0, 10) !== since
  )
    throw new Error("--drive requires YYYY-MM-DD");
  const token = process.env.GOOGLE_DRIVE_ACCESS_TOKEN;
  if (!token) throw new Error("Missing GOOGLE_DRIVE_ACCESS_TOKEN");
  async function get(path) {
    const response = await request(
      "https://www.googleapis.com/drive/v3/files" + path,
      {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      }
    );
    if (!response.ok) throw new Error("Drive HTTP " + response.status);
    return response;
  }
  const query = new URLSearchParams({
    q: "trashed = false and mimeType = 'text/markdown'",
    fields: "nextPageToken,files(id,name)",
    pageSize: "100",
  });
  const sources = [];
  do {
    const page = await (await get("?" + query)).json();
    for (const { id, name } of page.files) {
      if (
        !/^\d{4}-\d{2}-\d{2}_.*毎朝技術トレンド調査レポート.*\.md$/.test(
          name
        ) ||
        name.slice(0, 10) < since
      )
        continue;
      const raw = await (
        await get("/" + encodeURIComponent(id) + "?alt=media")
      ).text();
      sources.push({
        name,
        raw,
        url: "https://drive.google.com/open?id=" + id,
      });
    }
    if (!page.nextPageToken) break;
    query.set("pageToken", page.nextPageToken);
  } while (true);
  return sources;
}
