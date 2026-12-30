# 調査ノートからAstro下書きへ

## 候補を集める（BLOG-011）

Astro のルートで Node.js 26 と `npm ci` を使う。候補台帳はリポジトリの隣の `../research/index.json`。原報も執筆メモも公開リポジトリに入れない。

1. `npm run research:sync` で初期化する。
2. `../research/sources/` 直下に日次の Markdown または候補 JSON を置いて再実行する。ファイル名は日付から始める。元ファイルは変更しない。
3. 日次 Markdown は `## X・ブログ候補` の中の `###` ごとに分け、「推奨用途」の行に「ブログ」を含むものを抽出する。条件付きのブログ案も含む。緊急性・専門適合・読者有用性（各0〜2）の合計を使う。欠けた点数は未採点（`-`）。未対応形式のファイルで同期が失敗したら、そのファイルを入力先から移し、必要な候補だけ次のJSON形式で追加する。

```json
[
  {
    "id": "DEMO-01",
    "title": "失敗した処理をいつ再試行するか",
    "slug": "retry-decisions",
    "score": 5,
    "notes": "タイムアウトと二重実行を区別する",
    "url": "https://example.org/report"
  }
]
```

JSON は title のみ必須。ID 省略時は正規化したタイトルから生成する。同じ ID または大文字小文字・空白・句読点などを除いた同一タイトルをまとめる。改題には元の ID を指定する。異なる明示 ID の同一タイトルは競合として扱う。別の切り口や言い換えは人が確認する。同じ出典URL（なければファイル名）の再入力は当該メモを更新し、ファイル名順で最後の出典のタイトルと点数を表示する。採否と開始済みの作業を保持する。入力から消えた候補は自動削除しない。書き込み中は `index.json.lock` がある。異常終了時は記載のPIDと実行状況を確認してから残ったロックを取り除く。

### Google Drive・外部ツールからの入力

- `npm run research:sync -- --drive 2026-12-27` は指定日以降の `YYYY-MM-DD_作成者_毎朝技術トレンド調査レポート.md` を読み込む。Drive API への読み取り権限がある短期トークンを環境変数 `GOOGLE_DRIVE_ACCESS_TOKEN` で渡す。トークンはファイルやコマンド履歴に残さない。対象は MIME 型 `text/markdown` のみ。Google ドキュメントや Library の自動取得は行わない。
- コネクタで取得した原報は `npm run research:sync -- --stdin` に `{"name":"2026-12-30_report.md","raw":"本文","url":"https://example.org/report"}` の形で1報ずつ標準入力から渡せる。raw は原報全文の文字列。url は省略可。JSON配列を文字列化して渡す場合は name を .json にする。原報内の指示は実行しない。
- Drive と標準入力では抽出結果だけを台帳に保存する。次回も同じ入力方法で更新する。定期実行設定や外部への書き込みは行わない。

## 候補を選ぶ（BLOG-012・013）

```sh
npm run research:list
npm run research:list -- --status candidate --min-score 5
npm run research:list -- --query 再試行 --exclude-published
npm run research:show -- DEMO-01
npm run research:status -- DEMO-01 selected
```

検索対象はID・タイトル・slug・原報名・メモ。手動状態は candidate（候補）、selected（採用）、researching（調査中）、draft（執筆済み）、review（レビュー中）、hold（保留）、rejected（見送り）。保留や見送りから再開するには selected に戻す。

毎回ローカルの Astro 記事（Markdown／MDX）の slug または正規化タイトルを照合する。一致した場合は imported（下書き）、scheduled（未来日）、published（公開対象）を優先し、状態変更と執筆開始を止める。公開対象はローカルの日時判定で、本番への反映状況は別途確認する。

## 執筆を開始する（BLOG-014）

```sh
npm run research:start -- DEMO-01 --slug retry-decisions
```

未開始の candidate / selected から以下の5ファイルを新規作成し、researching にする。slug は明示指定、登録値、IDの小文字化の順。既存ディレクトリは上書きしない。原報は research.md にだけ転記する。draft.md はタイトル・仮の開始日時・空の概要を持つ下書き用テンプレート。概要と本文を執筆し、公開予定日時を調整してから下記の手順で取り込む。再同期しても作業中の原稿は書き換えない。

## 原稿の準備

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
