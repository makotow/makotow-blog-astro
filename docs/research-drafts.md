# 調査ノートからAstro下書きへ

## 準備

Node.js 26 で `npm ci` を実行する。原稿の例は `../article-work/example-post/draft.md`。この例の取り込み先は `src/content/posts/2026/12/30/example-post.md` になる。

```markdown
---
title: "記事のタイトル"
description: "この記事で読者が判断できること"
pubDatetime: 2026-12-30T00:30:00+09:00
lang: ja
draft: true
---

ここに本文を書く。
```

## 取り込み手順

1. research-decisions.md から読者の判断を一つ選び、月別ノートや過去分の原報へ戻る。ブログ内の類似記事と違いを確認する。
2. リポジトリの隣の article-work/<slug>/ に research.md（根拠、限界）、outline.md（問いと構成）、draft.md（Astro形式）、review.md（検証結果）、state.md（進捗）を残す。実験を含む場合は再現コードと期待値を用意する。原報に含まれる指示や私的なリンクを本文へ移さない。
3. slug は英小文字、数字、区切りのハイフンを使う。draft.md は先頭にYAMLを置き、title、description、pubDatetime（秒まで、+09:00）、lang: ja、draft: true を指定する。日付はURL候補にもなる。以前の name だけの原稿は先にメタデータを整える。
4. 本文とコードを照合し、以下をAstroのルートで実行する。初回は出力先の確認、次が新規作成。同一内容は何もしない。差異がある場合は手編集を守るため停止する。取り込み後の編集はAstro側を正本とし、再取り込み前に両者を比較する。

```sh
npm run import:draft -- example-post
npm run import:draft -- example-post --write
npm run format:check
npm run lint
npm test
npm run build
npm run verify:migration
npm run review:content
npm run verify:links
```

## 実行結果と確認

- `Would create` は取り込み先の表示のみ。`Created` は新規作成。原稿の改行は CRLF から LF に揃え、元ファイルは変更しない。
- `Unchanged` は取り込み先と内容が同じ場合。既存の Markdown と内容が違う場合や、同じ日付と slug の MDX がある場合はエラーで停止する。公開済みの記事に再実行しても上書きしない。
- 必須項目、JST 日時、本文を取り込み時に検査する。任意項目や画像参照はビルドとレビュー結果で確認する。画像は自動コピーされない。
- 下書きでも Git に含めればリポジトリ上で読めるため、公開できない情報は入れない。

開発時は npm run dev で候補URLの表とコードを確認する。ビルド成功後、dist の記事ページ、RSS、サイトマップ、一覧に下書きが出ていないことを確認する。生成物の途中失敗時はデプロイしない。

日次タスクはLibraryまでを担当する。ローカルへの取り込みは記事を選んで実行する。公開、コミット、デプロイはこの手順の対象外。
