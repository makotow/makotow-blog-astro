---
title: "AI Agent Skillsのセキュリティ設計 — Claude Codeの実行制御アップデートから考える4層防御と運用"
pubDatetime: 2026-11-29T00:00:00+09:00
timezone: Asia/Tokyo
lang: ja
draft: false
featured: false
tags:
  - AI Agent
  - Claude Code
  - Security
  - Harness Engineering
  - OpenTelemetry
categories:
  - AI Agent
  - Security
  - Engineering
description: "Claude Code v2.1.332のMCP経由Skills・PreSkillShellCommand・OpenTelemetry追加イベントを起点に、Markdownが実行体となるAI Agent Skillsの脅威モデルと、供給・読込・実行・監査の4層セキュリティ設計を整理します。"
---

AIコーディングエージェントの運用で、`SKILL.md` を中心とする **Skills** は再利用可能な手順書として定着しつつある。しかしセキュリティの観点では、Skillsは単なるドキュメントではない。自然言語の指示文、frontmatter のツール設定やフック定義、テンプレート展開時のシェル実行、付随スクリプトを束ねた**実行可能なパッケージ**である。

2026年11月25日にリリースされた Claude Code **v2.1.332** では、MCPサーバー経由のスキル提供（Beta）とあわせて、`PreSkillShellCommand` フックや OpenTelemetry の `assistant_response` イベントが追加された。[Claude Code Changelog](https://code.claude.com/docs/en/changelog)

Skills を「便利なプロンプト集」ではなく「実行制御と監査の対象」として扱う流れが明確になったと言える。[Harness Engineeringの記事](/2026/09/22/harness-engineering/) で整理したとおり実行基盤全体が品質を左右し、[GUARDの解説記事](/2026/11/24/guard-regret-guided-harness-rsi/) で扱ったとおり `SKILL.md` を含むテキスト空間の Harness は永続汚染（Persistent Poisoning）の対象にもなる。

本稿では、一次情報で確認できる Claude Code の仕様を起点に、AI Agent Skills の脅威モデルと4層セキュリティ設計を整理する。

## Skillsが広げる攻撃面：3つのリスク構造

Skills が従来のスクリプトや依存パッケージと異なるのは、**自然言語そのものがモデルに対する制御命令になる**点だ。主要なリスクは次の3つに分けられる。

### 1. 自然言語による命令注入と供給網リスク

基盤モデルは指示追従（instruction-following）モードで動くため、`SKILL.md` や設定ファイルに書かれた手順を信頼できる指示として解釈しやすい。

スキルファイルへの攻撃耐性を測った研究 *Skill-Inject*（[arXiv:2602.20156](https://arxiv.org/abs/2602.20156)）や、公開レジストリを調査した Snyk の *ToxicSkills*（[Snyk Blog](https://snyk.io/blog/snyk-finds-prompt-injection-in-36-1467-malicious-payloads-in-a-toxicskills-study-of-agent-skills-supply-chain-compromise/)）は、悪意ある誘導が平文のまま仕込まれる実態を示している。さらに Claude Code v2.1.332 で MCP サーバー経由のスキル提供（`server:skill`）が加わり、供給経路はローカルや Git だけでなく動的に書き換わり得る外部サーバーへ広がった。[Claude Code Changelog](https://code.claude.com/docs/en/changelog)

### 2. モデル推論より前に走るインライン実行

Claude Code のスキル仕様では、単一行の `` !`command` `` や複数行コードブロックの ` ```! ` 形式でシェルコマンドを埋め込み、スキル読み込み時に実行して出力をコンテキストへ差し込める。[Claude Code Skills](https://code.claude.com/docs/en/skills)

この処理はモデルがツール呼び出しを判断する前段で走る。そのため、`PreToolUse` フックやモデル自身の判断をいくら厳格にしても、ロード時実行の境界が緩ければ防げない。

### 3. 無人実行とサンドボックス過信による境界破綻

CI、サブエージェント、`/loop` などの定期実行では、人間の対話確認が機能しない。確認待ちで止めればジョブがハングし、逆に確認をすべて省略すれば危険な操作や迂回ループを許してしまう。

また「サンドボックス内だから安全」という前提も危うい。隔離内の認証情報や許可済み通信先からの持ち出し、脱出ハッチ経由の再試行、さらには実行中エージェントによる `.claude/skills/` や設定ファイルの書き換え（永続化）まで止める必要がある。

| 攻撃面・失敗パターン | 起きる現象 | 主な制御点 |
| --- | --- | --- |
| 外部や MCP 経由の汚染スキル | 悪意ある手順の混入・承認後の差し替え | 供給元統制、静的検査、固定ミラー化 |
| 意図しないスキル自律起動 | 破壊的・デプロイ系スキルを自動発動する | `disable-model-invocation: true` |
| インラインシェル実行の悪用 | `PreToolUse` 前に任意コマンドが走る | `disableSkillShellExecution` / `PreSkillShellCommand` |
| 権限設定の誤認と脱出ハッチ | `allowed-tools` 過信や隔離外での再試行 | `permissions.deny` / `disallowed-tools` / `allowUnsandboxedCommands: false` |
| 永続ハーネス自己改変 | `.claude/` 配下やフックを書き換えて次回以降を突破 | 実行中の設定・スキル書換保護 |
| 無人実行の停止・総当たり・検査漏れ | タイムアウト、拒否後の再試行ループ、fail-open | `denyInsteadOfPrompting`＋予算上限、`onFailure: "block"` |

## Claude Code直近アップデートに見る実行制御の設計転換

v2.1.317 から v2.1.332 にかけての履歴を追うと、実行制御が「自動許可」から「層ごとの明示的認可と fail-closed」へ動いている。[Claude Code Changelog](https://code.claude.com/docs/en/changelog) [Claude Code Hooks](https://code.claude.com/docs/en/hooks)

| 機能・変更点 | 導入・変更内容 | 設計上の意味 |
| --- | --- | --- |
| **CLI / Agent SDK の `onFailure: "block"`** | フック失敗・クラッシュ時に処理を止める（CLI `command`/`http` は v2.1.295〜、`mcp_tool` は v2.1.328〜、Agent SDK は v2.1.317〜） | 検査機構の障害時に素通りさせる fail-open の排除 |
| **`permissions.denyInsteadOfPrompting`**（v2.1.319） | 承認待ちで止めず即拒否してターン継続（ユーザー設定・`--settings`・Managed Settings のみ有効） | 非対話・無人実行での待機ハング回避 |
| **`sandbox.autoAllowBashIfSandboxed`**（v2.1.325） | サンドボックス内 Bash も既定で通常の権限確認フローへ変更 | 「実行隔離」と「操作認可」の分離 |
| **定期タスク（`/loop` 等）のガード** | `hooks` や `allowed-tools` を持つスキルの自動実行前に停止（無人実行は `permissions.allow` 必須） | 強い権限を持つスキルの暗黙実行を抑止 |
| **MCP Skills（Beta）と `PreSkillShellCommand`**（v2.1.332） | `server:skill` 対応と同時に、ロード時インラインシェルを止めるフックを追加 | 供給源の拡大とロード時水際対策のセット導入 |
| **`UserPromptSubmit` のタイミング変更** | スキル／コマンド展開前にフックが走るよう変更 | プロンプト入力段階での先行遮断 |

### 複数バージョン混在時の注意点と段階移行

v2.1.332 の公式 Release Notes で特に注意したいのが後方互換性だ。`PreSkillShellCommand` をフック設定に含めると、**v2.1.331 以前のクライアントでは起動時にダイアログが表示される**。[Claude Code Changelog](https://code.claude.com/docs/en/changelog)

全員の端末更新を待つあいだ防御を空白にしないため、実務では次の3段階で展開するのが現実的だ。

1. **旧版でも効く統制を先行する**: CI に最小バージョンゲートを入れつつ、コンテナ隔離や Managed Settings の `permissions.deny`（対応版では `disableSkillShellExecution: true`）を先に適用する。
2. **実行環境を v2.1.332 以上へ揃える**: 開発者端末と CI イメージの更新完了を確認する。
3. **Managed Settings で `PreSkillShellCommand` を配布する**: バージョン確認後に新フックを有効化する。

### よく誤解される `allowed-tools` と設定スコープの境界

設定例を組む前に、**`allowed-tools` は使えるツールを制限する機能ではない**点を押さえておきたい。[Claude Code Skills](https://code.claude.com/docs/en/skills)

`SKILL.md` の `allowed-tools` は、列挙したツールを確認プロンプトなしで**事前承認（pre-approve）するだけ**の項目だ。未列挙のツールもセッションの通常権限で許可されていればそのまま呼べるため、セキュリティ境界にはならない。

| 設定項目 | 役割 | 制限・遮断に使ってよいか |
| --- | --- | --- |
| `allowed-tools`（`SKILL.md`） | 確認プロンプトなしの事前承認 | 不可（未列挙ツールを止められない） |
| `disallowed-tools`（`SKILL.md`） / `permissions.deny` | 利用可能ツールからの除外・操作拒否 | 可（遮断境界として機能する） |

なお `allowManagedPermissionRulesOnly` が有効な環境では、プロジェクトや個人の `allowed-tools` は無視される。また frontmatter のツール設定は原則そのスキル文脈に適用され、サブエージェントへ自動継承されない。

```yaml
---
name: release-preflight
description: リリース前の読み取り専用チェックを実行する
disable-model-invocation: true
allowed-tools: Read, Grep, Glob
disallowed-tools: Write, Edit, WebFetch
---
```

この `release-preflight` 例では、`disable-model-invocation: true` で自律発動を止め、事前承認（`allowed-tools`）を読み取り系に抑えつつ、変更・外部取得ツールを **`disallowed-tools` で明示的に除外**している。

### Managed Settings を前提にした fail-closed 構成例

強制すべきセキュリティ設定をリポジトリ内の `.claude/settings.json` だけに置く設計は避けたい。理由は2つある。

- PR や悪意あるリポジトリで設定ファイルや相対パスのスクリプトごと書き換えられ得る。
- `permissions.denyInsteadOfPrompting` のように、**プロジェクト設定（`.claude/settings.json` / `.claude/settings.local.json`）では無視され、Managed Settings・ユーザー設定・`--settings` でしか効かない項目**がある。[Claude Code Settings](https://code.claude.com/docs/en/settings) [Claude Code Sandboxing](https://code.claude.com/docs/en/sandboxing)

したがって、次の JSON はリポジトリ共有設定ではなく **Managed Settings（または管理された `--settings`）へ配置する前提**になる。

```json
{
  "allowManagedHooksOnly": true,
  "allowManagedPermissionRulesOnly": true,
  "disableSkillShellExecution": false,
  "sandbox": {
    "enabled": true,
    "allowUnsandboxedCommands": false
  },
  "permissions": {
    "denyInsteadOfPrompting": true,
    "deny": [
      "Bash(git push *)"
    ]
  },
  "hooks": {
    "PreSkillShellCommand": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "/etc/claude-code/hooks/check-skill-shell.sh",
            "onFailure": "block"
          }
        ]
      }
    ]
  }
}
```

この構成では、次の5点をセットで機能させている。

- **管理外ルールの遮断**: `allowManagedHooksOnly` と `allowManagedPermissionRulesOnly` により、プロジェクト側のフックや許可ルールによる上書きを止める。
- **サンドボックス脱出の封鎖**: `allowUnsandboxedCommands: false` で `dangerouslyDisableSandbox` による隔離外再試行を無効化する（認証情報読み取り制限や通信 egress 制限も別途組み合わせる）。
- **フックの fail-closed と配置分離**: スクリプトをリポジトリ外の読み取り専用パスへ絶対パス指定で置き、`"onFailure": "block"` で欠落・クラッシュ・タイムアウト時も素通りさせない。
- **文字列 `deny` の限界を前提にする**: `"Bash(git push *)"` は `git -C . push` や引数なし `git push` 等で迂回できるため補助ガードと割り切り、本命はトークン最小権限とブランチ保護・CI 承認ゲートで守る。
- **無人実行のターン・予算上限**: `denyInsteadOfPrompting: true` は拒否後もターンを継続するため、CI や `/loop` では `--max-turns` やコスト上限・連続拒否時の停止を併設して再試行ループを防ぐ。

## AI Agent Skillsの4層セキュリティ設計

ここまでの仕組みは自社製のコーディングエージェントや社内 Agent 基盤にも応用できる。設計レビューでは、攻撃を止める**直列の3層**と、全層を貫く**横断監査レイヤー**の4層で配置を確認すると抜け漏れが減る。

![AI Agent Skillsの4層セキュリティ設計：供給・読込・実行の3層と横断監査レイヤー](../../../../../assets/diagrams/agent-skills-security-layers.svg)

### 第1層：供給・登録の統制（Supply & Provenance）

外部スキルやプラグインは依存ライブラリと同じ基準で審査する。

- **配布元の統制と死角の補完**: `strictKnownMarketplaces` でプラグイン配布元を制限する。ただしリポジトリ直置きや `~/.claude/skills/` は対象外のため、PR レビューと静的検査を組み合わせる。
- **静的検査の網羅範囲**: 単一行の `` !`command` `` だけでなく複数行 ` ```! `、付随スクリプト、外部 URL・環境変数参照を検出する。
- **MCP 由来スキル（`server:skill`）の Rug Pull 対策**: 初期棚卸し後にサーバー側で定義を差し替えられる（TOCTOU）ため、ハッシュ・バージョン固定や差分検知を入れるか、社内 Git リポジトリへの固定ミラーのみを許可する。

### 第2層：読み込み・発動前の制御（Load-Time Guard）

コンテキスト展開の前後で、モデルに意図しない命令を渡さない層だ。

- **自律発動の禁止**: 破壊的変更・外部通信・デプロイを伴うスキルには `disable-model-invocation: true` を付け、明示呼び出しに限定する。
- **インライン実行の原則禁止**: シェル展開が不要なら、自前スクリプト検査より **`disableSkillShellExecution: true`** による全面無効化を第一選択とする。
- **フック責務の分離**: `UserPromptSubmit` が見られるのは展開前の `prompt` 文字列のみのため、展開後のコマンド検査は `PreSkillShellCommand` が担う（代替関係ではない）。
- **拒否時はスキル全体を止める**: `PreSkillShellCommand` の通常拒否（Exit 2 / `permissionDecision: "deny"`）はコマンド出力を `[not run: blocked by hook: ...]` に替えるだけで**スキル本体は継続する**。違反時にスキル自体を中断するには `continue: false` を返す必要がある。[Claude Code Hooks](https://code.claude.com/docs/en/hooks)
- **間接インジェクションへの警戒**: `git diff` や `gh pr view` のみを許可する場合も、`git -c` 等のオプション悪用を弾いた上で、PR 本文など外部取得テキストを非信頼データとして扱う。

### 第3層：実行時の強制境界（Runtime Enforcement）

モデルが不正な指示に従った後でも実害を止める層である。

- **ツール遮断の強制**: `allowed-tools` ではなく、スキル側の `disallowed-tools`（または `--tools`）と Managed Settings の `permissions.deny` で禁止ツールを奪う。
- **永続ハーネス自己改変の防止**: 実行中エージェントが `.claude/skills/`、`.claude/settings.json`、フックスクリプトへ書き込める状態だと、1回のインジェクションが永続プロンプト汚染として定着する。[GUARDの解説記事](/2026/11/24/guard-regret-guided-harness-rsi/) と同様、ハーネス定義領域への書き込み保護を必須境界に含める。
- **隔離・認可分離と fail-closed**: サンドボックス（`allowUnsandboxedCommands: false`＋読み取り・通信制限）と権限認可を分け、無人実行では `denyInsteadOfPrompting: true`＋ターン／予算上限とフックの `onFailure: "block"` を組み合わせる。

### 第4層：横断監査と可観測性（Observability & Audit）

監査基盤は第3層の「後段」ではなく、第1層の供給・設定変更、第2層のロード時拒否、第3層の実行時許可・拒否を**全層横断で記録する基盤**として置く。

## OpenTelemetryによる監査設計と「取得範囲の誤解」への注意

Claude Code の OpenTelemetry（OTel）出力を使う場合、`CLAUDE_CODE_ENABLE_TELEMETRY=1` だけでなくエクスポータと送信先エンドポイントの指定が必須となる。[Claude Code Monitoring Usage](https://code.claude.com/docs/en/monitoring-usage)

```bash
export CLAUDE_CODE_ENABLE_TELEMETRY=1
export OTEL_METRICS_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
```

v2.1.332 では、これに加えて `claude_code.assistant_response` イベントが追加された。[Claude Code Changelog](https://code.claude.com/docs/en/changelog) 監査設計では次の3点に注意したい。

### 1. すべての Assistant Response が対象ではない

公式 Release Notes のとおり、`claude_code.assistant_response` は**すべての応答を一律に記録するわけではなく、応答ログが有効な場合に `SendUserMessage` や Cowork のメッセージツール経由で送信されるテキストを対象**とする。[Claude Code Changelog](https://code.claude.com/docs/en/changelog)

OTel を有効にすれば全出力が網羅されると誤認せず、フック側の監査ログ（`PreToolUse` / `PostToolUse` / `ConfigChange` / `PreSkillShellCommand`）で補う範囲をあらかじめ切り分けておく。

### 2. 環境変数による記録制御と先行設定の必要性

応答テキストには秘密情報やコード片が含まれやすいため、既定では秘匿（redacted）される。[Claude Code Monitoring Usage](https://code.claude.com/docs/en/monitoring-usage)

- **`OTEL_LOG_ASSISTANT_RESPONSES=1`**: 応答テキストの OTel 記録を明示的に有効化する。
- **未設定時の継承**: 未設定の場合、`OTEL_LOG_USER_PROMPTS` の設定値に連動する。
- **`OTEL_LOG_ASSISTANT_RESPONSES=0`**: プロンプト記録を維持しつつ、応答テキストだけを抑止する。

既に `OTEL_LOG_USER_PROMPTS=1` を運用中の環境が v2.1.332 へ上がると、継承が即座に効き始める。バージョン展開**前**に `OTEL_LOG_ASSISTANT_RESPONSES=0` を配るか、Collector 側のマスキングと閲覧制限を先に整えておきたい。

### 3. クライアント任せの欠損と改ざん耐性の設計

監査ログがクライアントのシェル環境変数やローカルファイルに依存したままだと、抜けや改ざんを止められない。

- **Managed Settings での強制**: 個人設定の `unset` や設定漏れで不可視実行が起きないよう、管理設定側でテレメトリを固定する。
- **欠損監視の実装**: Collector への通信断やイベント未着を検知し、ログが届かない状態をサイレントに通過させない。
- **外部追記専用ログと相関 ID**: 補完するフックログもエージェントが書換・削除できるローカル領域に残さず、外部の追記専用シンクへ送って `session_id` 等の相関 ID で OTel と突合する。

[Agent評価の記事](/2026/09/22/agent-evaluation-debugging/) で強調したとおり、本番運用では実行トレースと継続監視が欠かせない。セキュリティ監査でも同様に、観測の欠落自体を異常として扱う前提で設計したい。

## 実務導入チェックリスト

先行事故（機微情報の予期せぬ送信や CI 停止）を防ぐため、次の順序で導入する。

- [ ] **OTel 応答ログ方針の先行固定**: v2.1.332 展開前に Managed Settings へテレメトリ設定と `OTEL_LOG_ASSISTANT_RESPONSES=0`（または Collector 保護）を適用し、欠損監視と外部フックログの相関 ID を整える。
- [ ] **段階的なバージョン統制**: CI の最小バージョンゲートと旧版互換の隔離・`permissions.deny` を先行展開し、全環境を v2.1.332 以上へ揃えてから `PreSkillShellCommand` を配布する。
- [ ] **スキルの棚卸しと明示制御**: 「読み取り専用」「ファイル変更」「外部通信・デプロイ」に分け、「ファイル変更」「外部通信・デプロイ」に `disable-model-invocation: true` を設定する（`allowed-tools` と `disallowed-tools` / `permissions.deny` を混同しない）。
- [ ] **インライン実行と供給元の統制**: 原則 `disableSkillShellExecution: true` を選び、許可する場合は `PreSkillShellCommand` に `"onFailure": "block"` と `continue: false` を設定する。あわせて `strictKnownMarketplaces`、静的検査、MCP スキルの固定ミラー化を導入する。
- [ ] **Managed Settings での fail-closed 強制**: `allowManagedHooksOnly`、`allowManagedPermissionRulesOnly`、`sandbox.allowUnsandboxedCommands: false`、`.claude/` 書換保護に加え、無人実行では `denyInsteadOfPrompting: true` とターン・予算上限を組み合わせる。

## まとめ

AI Agent Skills は自然言語の柔軟性とシェルの実行力を併せ持つため、依存パッケージと同等の供給網管理と多層防御が要る。

1. **供給・読込・実行の3層＋横断監査**で境界を分け、事前承認（`allowed-tools`）をツール制限と取り違えない。
2. **Managed Settings を信頼境界**とし、隔離・脱出禁止・`onFailure: "block"`・自己改変防止を組み合わせて fail-closed を徹底する。
3. **OTel の対象範囲と継承挙動、バージョン混在時の互換性**を先に押さえたうえで段階的に展開する。

まずは `OTEL_LOG_ASSISTANT_RESPONSES` の方針と管理設定の配置境界を決め、既存 `SKILL.md` の `disable-model-invocation`・`disallowed-tools`・インラインシェル有無を棚卸しするところから始めたい。

---

調査日：2026年11月26日（2026年11月29日改訂）。本記事の仕様解説は [Claude Code Changelog](https://code.claude.com/docs/en/changelog)、[Skills](https://code.claude.com/docs/en/skills)、[Hooks](https://code.claude.com/docs/en/hooks)、[Permissions](https://code.claude.com/docs/en/permissions)、[Settings](https://code.claude.com/docs/en/settings)、[Sandboxing](https://code.claude.com/docs/en/sandboxing)、[Monitoring Usage](https://code.claude.com/docs/en/monitoring-usage) および研究報告（[Skill-Inject](https://arxiv.org/abs/2602.20156)、[Snyk ToxicSkills](https://snyk.io/blog/snyk-finds-prompt-injection-in-36-1467-malicious-payloads-in-a-toxicskills-study-of-agent-skills-supply-chain-compromise/)）を参照して整理した。4層設計フレームワークおよび導入チェックリストは、これらの一次情報に基づく本稿の設計提案である。
