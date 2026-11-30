---
title: "米銀のAIエージェント規約から考える認証・認可と委任アーキテクチャ — パスワード共有の限界と署名付き委任"
pubDatetime: 2026-11-29T00:00:00+09:00
timezone: Asia/Tokyo
lang: ja
draft: false
featured: false
tags:
  - AI Agent
  - Security
  - OAuth
  - FAPI
  - Finance
  - Delegation
categories:
  - AI Agent
  - Security
  - Engineering
description: "Citi・Wells Fargo・Chase・PNCのAIエージェント規約改定（一次原文）とRegulation E・UCC Article 4Aの論点を整理し、FAPI 2.0・RAR・強整合台帳・AP2 v0.2等の役割を分けた金融向け認証・認可アーキテクチャを設計します。"
---

2026年秋、米国の主要銀行が相次いでオンラインバンキング規約を改定し、外部AIエージェントに対する責任分界を一斉に引き直した。各行の立場は異なるものの、いずれも顧客側に重い負担を課している。

- **Citi**：「ログイン情報を渡したら、その後に漏えいしてもすべてあなたの責任」
- **Wells Fargo**：「Agentの行為も誤作動も、利用をやめた証拠の保持もすべてあなたの責任」
- **Chase**：「パスワードでのログインは禁止、承認済みAPIによる口座データ参照なら認める」
- **PNC**：「ID/PWやブラウザ自動化を禁止、直接認証での範囲指定と二段階確認を想定」

この一連の改定が露呈させたのは、技術と契約の深刻なねじれである。顧客がブラウザ操作型のAIエージェントにID・パスワードを渡している限り、銀行は「人間の操作」と「Agentの操作」を見分けられない。どの権限を委任し、いつ取り消したのかを暗号学的に検証する手段もない。

そのため銀行は、現行のクレデンシャル共有モデルを前提に「すべて本人責任」と規約を書き換えて自衛に走った。責任の切り分け自体が技術的に不可能だからである。

本稿ではまず、米銀4行（Citi・Wells Fargo・Chase・PNC）の規約改定と、米国消費者保護法（Regulation E・UCC Article 4A）との未決着の論点を整理する。その上で、「参照中心のAPIでは自律決済を満たせず、粗いOAuthスコープのまま更新系を開放しても権限内の誤送金を止められない」という構造を踏まえ、**銀行直結APIの細粒度条件強制と外部商取引向けの署名付き委任を組み合わせたアーキテクチャ**を設計する。

## 2026年10〜12月の米銀規約改定：何が起きているのか

### 背景：10万ドル送金報道と金融機関の警戒感

銀行が外部AIエージェントとの線引きを急いだ背景には、通常の顧客ログインと同じ経路で外部ソフトウェアが口座へ侵入するリスクがある。

2026年10月27日のAmerican Banker報道（SubstackおよびDecryptによる二次引用経由）では、ある米大手銀行で外部AIエージェントが顧客ログインに見える形でアクセスし、パスワードリセットや送金先変更、さらに10万ドル規模の送金を実行した事案が紹介されている。なお、Chaseの改定規約も同日の10月27日に発効しており（通常は事前告知期間を要する）、この報道が全行の改定を直接引き起こしたというより、以前から存在した脅威認識を象徴する事案と捉えるのが妥当だ。

金融機関の警戒感は調査数値にも表れている。ダラス連邦準備銀行（第11連邦準備区）が2026年10月27日〜11月4日に銀行関係者70名へ実施した特別調査（[Banking Conditions Survey Special Questions](https://www.dallasfed.org/research/surveys/bcs/specquest/2026/bcs2607sq)）では、次のような結果が出た。

- オンラインバンキング上のAIエージェント活動を**すでに制限済み**：**11.4%**
- **今後6か月以内に導入予定**：**22.9%**
- 導入していない（No）：**38.6%**／不明（Don't know）：**27.1%**（計 **65.7%**）

業界全体が一斉に全面制限へ移行した段階ではないものの、大手行を中心に規約整備が先行している状況が読み取れる。

### 主要4行の規約改定の整理（一次原文）

> [!NOTE] 一次情報源の確認範囲
> Citi（印刷版規約・オンライン送金規約）、Wells Fargo（改定全文）、Chase（Digital Services Agreement PDF）、PNC（Digital Services Agreement 2026年12月19日発効版PDF）の4行すべてについて、一次規約の原文を直接確認して整理している。

| 銀行 | 発効・改定時期 | 対象規定 | 基本スタンス | 主な顧客責任・要件 |
| --- | --- | --- | --- | --- |
| **Citi** | 2026年11月改定 | Online User Agreement **Section H**／Online Funds Transfers **Section 4** | 禁止ではなく「注意（caution）」 | 第三者Agentの行為に加え、再共有・漏えい後の行為も本人承認扱い（Citi提供AIは除外） |
| **Wells Fargo** | 2026年11月24日発効 | Online Access Agreement **Section 15**／Section 2(d)・17(c)・20(c) | `AT YOUR OWN RISK` での許容＋広範な転嫁 | 操作された入力等による誤指示、**失効証拠の保持・提出**、通知までの責任継続。Agent登録義務付け権を留保 |
| **Chase** | 2026年10月27日発効 | Digital Services Agreement **Section 9** | パスワード共有の**禁止**＋承認済みAPIでの**データ参照**許容 | 禁止違反のアクセスに加え、API経由で許可したデータアクセスのリスク負担も顧客に適用 |
| **PNC** | 2026年12月19日発効版 | Digital Services Agreement **Third-Party AI Agents pp.8–10**／**Security p.8** | ID/PW/OTP・ブラウザ自動化・共有セッション**禁止**＋直接認証接続 | 明示許可なき支払い禁止。準備後の本人確認を要求可能。失効は合理的機会後に発効し、既受付指示・Agent保持データは対象外 |

各行の条項には、後の認証・認可アーキテクチャの要件に直結する重要な論点が含まれている。

#### Citi（2026年11月改定）

[Citi Online User Agreement](https://www.citi.com/tandc/view-printable-version) に **Section H（Use of Third-Party Artificial Intelligence (“AI”) Agents）**、[Agreement for Online Funds Transfers](https://online.citi.com/JRS/forms/wire_xfrs_tsandcs.html) に **Section 4** を新設した。

- **禁止ではなく注意喚起**: 利用を明示的に禁止せず、「caution（注意喚起）」の体裁をとる。
- **再共有・漏えい後も本人承認**: ログイン情報を渡したAgentの行為だけでなく、その情報が第三者や別Agentへ再共有・漏えい（*further shared, leaked, or otherwise distributed*）された後の行為まで「本人による承認」とみなす。
- **法令留保と自社ツールの除外**: 誤実行や権限超過には「適用される法律が別に認める場合を除き（*except as otherwise permitted under applicable law*）」と留保を置く。一方、Citi自身がCiti OnlineやCiti Mobileを通じて提供するツール（自社提供の第三者AIツールを含む）は適用除外としている。

#### Wells Fargo（2026年11月24日発効）

[Online Access Agreement](https://www.wellsfargo.com/online-banking/online-access-agreement/) に **Section 15** を新設し、Section 2(d)・17(c)・20(c) を改定した。規定の網羅性は確認した中で最も強い。

- **広い定義（15(a)）**: AI Agentを *autonomous, semi-autonomous, or non-autonomous action*（自律・半自律・非自律の行動）をとるソフトウェアや技術として広く定義した。
- **プライバシー適用外とみなし承認（15(b)-(d)）**: 銀行のプライバシー方針が第三者Agentに及ばない点への同意を求め、Agentの操作を銀行の追加確認なしに本人の指示とみなす。
- **プロンプトインジェクションの顧客負担（15(e)）**: 利用を `AT YOUR OWN RISK` とし、不完全・不正確または**操作された入力（*incomplete, inaccurate, or manipulated inputs*）**による意図しない送金等も顧客責任に含めた。
- **失効証拠の保持要求と通知義務（15(f)・17(d)）**: 顧客に対し、Agentへの認可を適時に取り消し、**失効の証拠を保持して銀行の求めに応じて提出すること（*You should retain evidence of such revocation and provide such evidence to us, at our request.*）** を求める。Section 17(d)に基づく銀行への通知完了まで顧客責任が続く。二次報道が引用するAmerican Bankerの取材において、Wells Fargo広報は「認可と失効が銀行の外側で起きるため銀行からは見えない」ことを理由に挙げているが、有効な証拠の形式は規約上明示されていない。
- **API制限・Agent登録権の留保（15(g)）**: APIアクセス制限権に加え、将来「利用するAI Agentの銀行への登録を義務付ける（*requiring that you register your AI Agents with us*）」権利を留保した。
- **法人・UCC 4A取引への拡大（17(c)・20(c)）**: UCC Article 4A-202(b)に言及し、AI Agent等へのアクセス許可が合意済みセキュリティ手順に悪影響を与え得るリスクを顧客が受け入れると定めた。補償（Indemnification）対象にもAI Agentを追加している。

#### Chase（2026年10月27日発効）

[Digital Services Agreement（PDF・Last updated Nov 2026）](https://www.chase.com/content/dam/legal-agreements/library/en/dsa_la/versions/dsa_la.pdf) のSection 9（pp.14–16）で、外部ツールへのアクセス方針を明確にした。

- **認証情報によるログイン禁止**: 外部AI・自動化ツール・データアグリゲーターが顧客のログイン情報を使ってアクセスすることを禁止している。
- **承認済みAPIによる参照容認**: 顧客の承認を得たうえで、承認済みAPIを通じて**顧客の口座データへアクセスすること（*access customer account data*）**は認めている。
- **API経由アクセスにもリスク負担を適用**: Page 15末尾の条項で、意図しない取引・権限超過・第三者によるデータ二次利用などのリスク負担（(i)–(viii)）は、禁止違反の共有だけでなく **「APIを通じて認可したあらゆる口座データアクセス」にも適用される** と明記している。

#### PNC（2026年12月19日発効版）

Digital Services Agreement（Version Effective 12/19/2026、pp.4–5・8–10・67–68）では、4行の中で最も技術的な接続要件まで踏み込んだ条項を置いている。

- **自律・半自律への限定と自社AIとの分離（pp.4–5, 67–68）**: `Third-Party AI Agent` を「自律または半自律（`on an autonomous or semi-autonomous basis`）で行動する権限を与えられたソフトウェア等」と定義し（CitiやWells Fargoの「非自律」を含まない）、PNC自身が提供する `AI Features`（pp.67–68）と明確に切り分けた。
- **直接認証接続とブラウザ自動化の明文禁止（p.9）**: PNCが用意する手段で「PNCに直接認証し、対象口座（Eligible Account(s)）・情報・期間・権限を指定」する接続方式を定める。その一方、ID・PW・OTP共有に加え、**`browser automation, screen scraping, an embedded or shared browser session, or similar technology` を明文で禁止**した。仮にその共有ブラウザセッション内で顧客本人が認証・確認を行ってもPNCの承認とはみなさない。
- **準備・補助と本人確認の二段階構成（p.10）**: 明示許可がない限り支払い・送金・取引の開始や完了を禁じつつ、Agentが指示を `prepare or facilitate`（準備または補助）し、処理前に顧客へ `review, authenticate, approve, or confirm` を求める構成を想定している。
- **改変データ免責とセキュリティ手順拘束（p.8, p.10）**: 他者・他システムにより改変された情報（`altered by another person, system, or service`）への依存を含む誤動作を免責する（p.10）。また消費者預金のEFT保護対象外では、User ID/PW＋OTP・PIN・USBセキュリティキー等の手順に適合した指示はAgentの無権限実行でも顧客を拘束する（`Commercially Reasonable Security Procedures`、p.8）。
- **失効における3つの境界（`Changing or Ending Access`、p.10）**: 失効は①PNCが受領し処理する**合理的機会を得た後に発効**し、②**既受付の処理対象指示には影響しない**。さらに③Agentが保持するデータやサービス終了は**顧客からAgent側へ別途連絡を要する場合がある**と明記している。

## Regulation E・UCC Article 4Aとの法的衝突（未決着の論点）

銀行側が利用規約でここまで踏み込んだ免責を並べたものの、**これらの条項が米国法上でそのまま有効と認められるかどうかは、現時点では未決着**である。銀行約款と米国連邦法・州法の間には、少なくとも3つの衝突がある。

### 消費者保護の原則と「権限超過」の境界線

個人の銀行口座における電子資金移動（EFT）は、電子資金移動法（EFTA）に基づく **Regulation E（12 CFR Part 1005）** の保護対象となる。Regulation Eは無権限の電子資金移動について消費者の損失負担上限を厳格に制限しており（発覚から2営業日以内の通知で最大50ドル等）、**[EFTA 15 U.S.C. § 1693l](https://www.law.cornell.edu/uscode/text/15/1693l)** は契約による権利放棄（waive）を禁じている。CFPB（消費者金融保護局）のFAQでも、利用規約によってRegulation E上の保護を外すことはできないと明記されている。

ところが同じRegulation Eの **[12 CFR § 1005.2(m)](https://www.law.cornell.edu/cfr/text/12/1005.2)** および公式解釈 Comment 2(m)-2 には、例外規定がある。「消費者が自らアクセス手段（access device）を渡した相手が与えられた権限を超えて送金しても、消費者が銀行に『権限を取り消した』と通知するまでは無権限送金に当たらない」という扱いである。

この2つの規定の狭間で、AIエージェント特有の次の3点が未決着の争点となっている。

1. **漏えい後の送金は本人責任か**
   Citi Section Hは、Agentに渡した認証情報が再共有・漏えいした後の不正送金まで本人承認とみなす。しかしCFPBのFAQでは、利用を許諾した第三者事業者がハッキングされ認証情報が盗用されたケースは「無権限取引」に該当し得ると解されており、15 U.S.C. § 1693l と衝突する可能性がある。
2. **プロンプトインジェクションは「権限超過」か「不正介入」か**
   Wells Fargo Section 15(e)は、`manipulated inputs` による誤送金を顧客責任とする。これがComment 2(m)-2の「権限超過」に収まるのか、外部攻撃者による無権限の不正介入と同視すべきなのか、現行規則に明確な基準はない。
3. **「失効の証拠」という要件の空洞化**
   Wells Fargo Section 15(f)は顧客に失効証拠の保持を求める。しかしAIチャット画面で連携停止を指示したスクリーンショット等では、認証トークンや保存パスワードが実際に消去された証明にならず、改ざんも容易である。銀行側に統一的な失効基盤がないまま証拠保持を求めても、紛争解決の基準になりにくい。

### 法人口座・電信送金における保護枠組みの違い（UCC Article 4A）

見落とされがちなのが、**法人利用と電信送金（Wire Transfer）における法制度の違い**である。Regulation Eの対象は個人（消費者）口座のEFTに限定されているため、企業の法人口座やFedwire等の電信送金には **UCC Article 4A** が適用され、50ドル上限のような一律保護は働かない。

**[UCC § 4A-202(b)](https://www.law.cornell.edu/ucc/4A/4A-202)** は、無権限の支払指図を顧客負担とする条件として次の2点を求める。

- 銀行と顧客が合意したセキュリティ手順が**商業上合理的（commercially reasonable）**であること
- 銀行が誠実にその手順と顧客の書面合意に従って指図を受領したこと

しかしWells FargoはSection 17(c)でUCC 4A-202(b)に言及しつつ、「AI Agentにアクセスを許せば合意したセキュリティ手順に悪影響を与え得るリスクを顧客が受け入れる」と追記した。法人口座のID/PWを汎用Agentへ渡す運用は、セキュリティ手順の合理性による保護すら自ら手放す立場に置かれる。

## 4つの選択肢の比較と「API化だけでは解けない」論点

現状の防御策から次世代モデルまでを4つのアプローチに整理すると、それぞれの技術的限界が明確になる。ここで注意すべきは、**①入口遮断と②クレデンシャル共有＋規約転嫁は「①から②への進化」ではなく、公式API未整備期における並行的防御反応**である点だ。

![金融AIエージェントのアクセス制御：4モデル比較と到達点](../../../../../assets/diagrams/bank-agent-access-evolution.svg)

| アプローチ | 代表例・構成技術 | 銀行側の識別単位 | 強み・改善点 | 残る欠陥・限界 |
| --- | --- | --- | --- | --- |
| **① 入口遮断**（Bot検知・規約禁止） | API未整備期の防御反応（一部銀行・航空会社の未承認Agent遮断） | 人間 / Bot 推定のみ | 初期コストが低く明らかなスクレイパーを弾ける | ブラウザ操作型Agentと人間の判別が困難でいたちごっこになる |
| **② クレデンシャル共有＋規約転嫁** | API未整備期の防御反応（Citi Section H / Wells Fargo Section 15） | 本人 ID / PW のみ | 銀行側のAPI改修なしで既存UIのまま規約だけで防衛できる | 失効が不可視、漏えい後も本人扱い、プロンプト汚染の被害上限なし |
| **③ 承認済みAPI＋OAuth同意管理** | Chase Section 9（参照）／ PNC直接認証接続（12/19発効版）／ 日本の電子決済等代行業API | OAuth `client_id` ＋ トークン | アプリ単位の識別、トークン失効が可能 | Chase型は参照中心で自律決済を満たせず、**粗いスコープのまま更新系へ広げると権限内の誤送金を止められない** |
| **④ 細粒度条件強制＋署名付き委任** | 導入途上・試作：FAPI 2.0 + RAR + 強整合台帳 ／ AP2 v0.2 ／ 日立PoHD(試作) | `sub`（本人）＋ `client_id` / `act` ＋ 条件署名 | 委任範囲（上限・宛先・期限）と台帳上の失効時点を双方で検証可能 | **被害上限の有界化**にとどまり、枠内の意味的誤送金は残る。損失配分の契約合意が必須 |

### 「承認済みAPI（③）へ移れば十分か」に対する二段構えの検討

従来のOAuthによるAPI化に対する反論は、2段階に切り分ける必要がある。

**第一に、現行のChase型承認済みAPIの射程は「口座データの参照」にとどまる。** Chase Section 9が明示的に許容しているのはアカウントデータの読み取りであり、「請求書の支払いや資産移動をAgentに任せたい」という更新系のニーズを満たせない（加えてAPI経由のデータアクセスでも二次利用等のリスク負担を顧客に置いている）。

**第二に、仮に粗いOAuth `scope`（例：`payments:write`）のまま更新系（送金）APIを開放しても、権限内の誤送金は止められない。** LLMが請求書PDFのプロンプトインジェクションを踏んだり、「10,000円」を「100,000円」と誤解釈して攻撃者口座へ送金要求を出しても、銀行側からは正規のスコープを満たしたリクエストに見えるため機械的に遮断できない。

ここで、**「不正実行を止める予防効果」と「第三者にも検証可能な署名証跡」を混同しない**ことも重要になる。

- **銀行直結APIで権限外送金を止めるだけ**なら、後述の **RAR（RFC 9396）や取引別同意DBの強制検証** で十分に予防でき、全取引にクライアント側の暗号署名付きMandateが必須になるわけではない。
- **署名付き委任（AP2 v0.2や生体一体署名など）** が追加で要るのは、①加盟店・決済網・銀行を跨ぐ商取引で意図の連鎖を検証したい場合、②銀行DB外でも顧客や裁定機関・裁判所へ提示できる独立検証可能な非否認証跡が求められる場合である。

## 金融向けAIエージェントの認証・認可・委任アーキテクチャ

米銀規約が突きつけた4つの課題——①Agentの識別と登録（Wells Fargo 15(g)）、②トークン漏えい時のリプレイ防止（Citi Section H）、③粗いスコープ内での暴走抑止、④双方で検証可能な失効証明（Wells Fargo 15(f)）——を解くため、銀行直結APIを核とした4層アーキテクチャを設計する。

### 適用範囲・成熟度・達成できる保証の境界

設計に入る前に、本モデルの成立境界と技術成熟度を明確にしておく。

1. **基本スコープは「銀行登録・管理型Agent基盤 × 個人口座（単一Principal）」**
   銀行が事前登録・審査（またはAttestation検証）を行える管理型SaaS/エンタープライズAgent基盤と、個人口座を主対象とする。
2. **法人口座への適用には組織承認が別途必要**
   UCC Article 4A対象の法人口座へそのまま適用すると、単一 `sub` と個人スマホ生体承認モデルでは破綻する。法人経理では、起票者と決裁者を分ける職務分掌（Dual Control）、組織ロール管理、退職・異動時の連動失効を追加要件とする。
3. **非管理のローカルPC Agentの受け皿**
   個人PC上の汎用ブラウザ操作Agentは同一OSユーザー権限下で動くため、Egress Proxyによる信頼境界分離が成立しにくい。ここへ無理にフル自律APIを要求するとパスワード共有（②）へ逆流するため、実行権のない **下書き作成専用（Draft-only）API ＋ 銀行公式アプリでの帯域外承認** を現実的な受け皿として分離する。

> [!WARNING] 技術が保証できる境界（Blast Radius の有界化）
> たとえ「指定電力会社へ上限5万円・月1回」をRARと署名で固定しても、本来の請求額が1万円の月にAgentが4万円と誤読して送金した場合、宛先・上限・回数・期限のすべてが条件内のため提案モデルでも遮断できない。技術が保証できるのは **被害上限（Blast Radius）の有界化と事実証跡の双方検証可能性** までであり、枠内の意味的妥当性まで求めるなら真正な請求情報との照合または金額確定後の都度確認が不可欠となる。

あわせて、本稿で扱う技術要素の成熟度を3段階に区別する。

| 区分 | 該当する技術要素 | 本アーキテクチャでの位置づけ |
| --- | --- | --- |
| **確定標準**（今日から採用可能） | OpenID FAPI 2.0（PAR RFC 9126 / PKCE / DPoP RFC 9449 / mTLS RFC 8705）、OAuth 2.0 RAR（RFC 9396）、WebAuthn/FIDO2、RFC 7009 | **銀行直結APIの必須コア層**（RARの支払い詳細スキーマ自体はAPIごとの独自プロファイル設計が必要） |
| **標準化途上・拡張用途** | OAuth Client Attestation、RFC 8693 Token Exchange、AP2 v0.2（FIDO Alliance 2026年4月寄贈）、ERC-7710 / ERC-7303（Draft） | 下流マルチエージェント再委任（RFC 8693）、加盟店・決済網を跨ぐ外部商取引連携（AP2 v0.2） |
| **試作・本稿の設計提案** | 日立 PoHD（2026年11月17日試作発表）、**銀行署名付き失効レシート**（RFC 7009標準外の独自拡張） | 生体一体署名の先端動向（PoHD）、紛争時の双方検証可能な失効証跡を実現するための銀行側拡張提案 |

![金融向けAIエージェントの認証・認可・委任アーキテクチャ（4層モデル）](../../../../../assets/diagrams/bank-agent-authn-authz-architecture.svg)

全体は、**人間側（Zone A）**、**管理型Agent基盤＋認証仲介（Zone B）**、**銀行 認可サーバー＋強整合 同意・残枠・失効台帳（Zone C）**、**銀行 リソースサーバー＋ポリシー検証ゲートウェイ（Zone D）** の4区画で役割を分離する。

### 層1：アイデンティティ分離と登録（Wells Fargo 15(g)への回答）

第一の原則は、**「人間のアイデンティティ（`sub`）」と「代行するAgentのアイデンティティ（`client_id` / `act`）」を絶対に混ぜないこと**である。

#### FAPI 2.0 Authorization Code Flow を初回委任の基本とする

上図のFlow (1)〜(3)に示すとおり、顧客が初めてAgentへ銀行アクセスを認可する際は、**FAPI 2.0準拠のAuthorization Code Grant**（PAR＋本人強認証＋Authorization Code＋PKCE＋クライアント認証/Attestation＋DPoP/mTLS鍵紐付け）を用いる。

銀行の認可サーバー（AS）は認可時点で顧客の `sub` と登録済みAgentの `client_id` の双方を確定できるため、**初回委任フローに RFC 8693 Token Exchange を挟む必要はない**。本人セッションの無制約 `subject_token` をAgentへ渡して交換させる設計は、クレデンシャル預託と同等のリスクを再導入するため避けるべきだ。

#### RFC 8693 Token Exchange は下流の再委任に限定する

**[RFC 8693](https://www.rfc-editor.org/rfc/rfc8693)** が活きるのは、認可済みの親Agentが社内の専門サブAgent（決済実行Agent等）へ権限を引き継ぐマルチエージェント構成である。初期運用は単一ホップ委任を原則とし、再委任を許す場合は銀行AS側で以下を機械強制する。

- **許可サブAgentの限定**: RFC 8693 §4.4の `may_act` クレームで委任先を縛る
- **RAR条件の単調縮小**: 子トークンの権限が親の条件を絶対に超えないよう制限する
- **カスケード失効の保証**: 単一の親 `consent_id` へ紐付け、親の失効時に全派生トークンを一括停止する（なお §4.1 のとおり `act` クレーム自体は識別情報であり、権限検証はリソースサーバー／ポリシー層が担う）

#### Egress Proxy による鍵隔離

LLMが推論や外部文書処理を行うサンドボックス環境には、長期リフレッシュトークンやDPoP秘密鍵・mTLS証明書を一切置かない。Agentランタイムは抽象的なAPI要求を **Egress Proxy** へ渡し、Proxy層が送信者制約署名を付与する。

> [!NOTE] Egress Proxy の防御境界（Confused Deputy 問題）
> この隔離が防ぐのは「LLMサンドボックスからの鍵・トークン抜き取り」までである。LLMがプロンプト汚染を受けて正規ツール経由でProxyへ送金を依頼すればProxyは正当な署名を打ってしまう（**Confused Deputy攻撃**）ほか、サードパーティAgent事業者自体が侵害されればProxyの鍵も危険に晒される。事業者側の署名鍵はHSM/KMS（非エクスポート鍵）で保護し、ランタイム↔Proxy間をユーザー単位の短命セッションで分離した上で、不正実行自体は層3・層4のポリシー検証と異常検知で止める多層防御が不可欠となる。

### 層2：送信者制約と金融グレード保護（Citiの漏えいリスクへの回答）

第二の層は、アクセストークン単体が通信経路やログから漏えいしても第三者の使い回しを無効化する仕組みであり、2025年2月22日にFinal仕様となった **[OpenID FAPI 2.0 Security Profile](https://openid.net/specs/fapi-security-profile-2_0-final.html)** を採用する。

#### PAR（RFC 9126）＋ PKCE（S256）

Agentは事前にバックチャネルの認証済みTLS通信で認可リクエストを銀行ASへ登録（**[RFC 9126](https://www.rfc-editor.org/rfc/rfc9126)**）し、単回利用・短命の `request_uri` を受け取る。これによりフロントチャネルでのパラメータ改ざんや漏えいを防ぐ。

#### Sender-Constrained Access Token（DPoP / mTLS）

Bearerトークンは盗まれた瞬間に誰でも使えるため金融用途では使わない。**mTLS（[RFC 8705](https://www.rfc-editor.org/rfc/rfc8705)）** でクライアント証明書へ束縛するか、**DPoP（[RFC 9449](https://www.rfc-editor.org/rfc/rfc9449)）** でAPI呼び出しごとにDPoP Proof JWTを署名・添付させる。トークン文字列が流出しても、秘密鍵を持たない第三者からのリプレイは銀行側の玄関口で拒否される。

#### WebAuthn / FIDO2 による Dynamic Linking

標準のWebAuthn assertionは `authenticatorData` と `clientDataJSON` ハッシュに対する本人確認であり、単体では「どの金額・宛先に同意したか」を拘束しない（またUser Verificationは生体だけでなく端末PINも含み得る）。

そこで高リスク操作や委任確定では、**銀行側が確定させた取引・委任ペイロード（宛先・金額・版・有効期限）の正規化ハッシュを単回 `challenge` に結合する Dynamic Linking** を実装する。銀行公式のTrusted Surface上で承認させ、内容が1文字でも変われば承認を無効化する設計とする。

### 層3：細粒度条件強制（RAR＋原子的台帳）と外部商取引向け署名付き委任

第三の層は、粗いスコープ（`payments:write`）による暴走を防ぎ被害上限を有界化する層である。「銀行直結APIでの条件強制」と「外部商取引・第三者検証向けの署名付き委任」を明確に分担させる。

#### 1. OAuth 2.0 RAR（RFC 9396）による独自プロファイル設計と原子的枠消費

**[RFC 9396（Rich Authorization Requests）](https://www.rfc-editor.org/rfc/rfc9396)** の §2.2 が標準化する共通フィールドは `locations`、`actions`、`datatypes`、`identifier`、`privileges` のみであり、具体的な金融取引制約は銀行または業界プロファイル側で設計する必要がある。以下は、毎月の定額・上限付き支払いを例にした**銀行API独自プロファイルの設計例**である。

```json
[
  {
    "type": "jp_bank_payment_initiation_v1",
    "locations": ["https://api.bank.example/v1/payments"],
    "actions": ["initiate"],
    "beneficiaryId": "ben_9f83c2a1",
    "remittanceReference": "CUST-2026-88412",
    "instructedAmount": {
      "currency": "JPY",
      "maxAmountPerTx": "50000",
      "cumulativeMaxAmount": "50000"
    },
    "constraints": {
      "period": "2026-12",
      "maxExecutions": 1,
      "validUntil": "2026-12-31T23:59:59+09:00"
    }
  }
]
```

この設計例には、実務上の破綻を防ぐ3つの重要要件を組み込んでいる。

- **口座番号ハッシュを使わず `beneficiaryId` と `remittanceReference` を使う**
  Agentから全銀口座情報のSHA-256ハッシュ等を提示させると、同意画面で受取人名義や口座番号を平文表示できずWYSIWYS（見たものへの署名）が崩れる。さらにソルトなしでは国内全銀の口座空間（約3.5万店舗×科目×7桁口座番号≒約39bit）がGPUで総当たり復元され得る。よって**銀行側で事前登録・名義照会済みの不透明ID（`beneficiaryId`）** を使い、同意画面では検証済みの平文名義・口座番号を表示する。また共有収納口座への契約すり替えを防ぐため、`remittanceReference`（顧客番号等）まで拘束する。
- **期間単位と累積上限の明記**
  「毎月1回」といった定期枠は `validUntil` だけでは表現できない。小額分割によるスマーフィングを防ぐため、`period`（例：`2026-12`）と1回上限・期間累計上限（`cumulativeMaxAmount`）を併記する。
- **強整合台帳での原子的枠消費と冪等性**
  RFC 9396自体は認可条件の表現仕様であり、`maxExecutions: 1` といった状態付き制約を強制しない。トークン照合だけでは並行リクエストや「送金確定後のタイムアウトに対する別 `jti` DPoP再送」で二重送金が起きる。Zone DのPEPは `consent_id` 単位の残枠台帳に対し**原子的CAS（Compare-And-Swap）で枠を予約・消費**し、取引単位の `Idempotency-Key` と状態機械（`pending / committed / failed / unknown`、タイムアウト時は安易に枠を戻さず勘定系照会後に確定）を結合する必要がある。

#### 2. 外部商取引・第三者検証向けの署名付き委任（AP2 v0.2 / 日立 PoHD / ERC Draft）

EC加盟店や決済ネットワークを跨ぐ購買や、銀行以外の第三者へ提示する可搬な証拠が要る領域では、署名付き委任プロトコルが補完的な役割を果たす。

- **AP2 v0.2（Agent Payments Protocol）**
  Googleが2025年9月に発表し、2026年4月にFIDO Allianceへ寄贈されたオープン仕様（[AP2 v0.2 Specification](https://ap2-protocol.org/ap2/specification/)）は、UCP等の商取引プロトコル上のセキュリティ層を担う。v0.2ではVerifiable Digital Credentials（VDC）に基づく **Checkout Mandate（Open / Closed 状態）** と **Payment Mandate**、および各 **Receipt** を中心に、5ロール（**必ずNon-Agenticでなければならない Trusted Surface** を含む）と検証責任を定める。銀行直結振込を代替するものではないが、銀行がCredential Providerとして商取引エコシステムへ参加する際の標準インターフェースとなる。
- **日立のPoHD（Proof of Human Delegation、2026年11月17日試作発表）**
  株式会社日立製作所が「Human Sovereignty Assurance（HSA）」の第一歩として発表した試作技術（[日立製作所ニュースリリース](https://www.hitachi.com/ja-jp/press/articles/2026/11/1117b/)）である。銀行ATM等で実績のある公開型生体認証基盤（PBI）を活用し、**本人認証と委任状への電子署名をアルゴリズムレベルで不可分とする**。初回生成した秘密鍵を継続保管せず、承認の都度、顔や指静脈等の生体情報から復元して署名し即消去することで偽造リスクを下げる（調達業務を想定した生成・署名・検証まで試作済み）。一方で実導入には、①単一ベンダー独自PBIへの依存、②承認時のHuman-Present前提、③署名・検証APIや既存基盤との接続要件が今後具体化される段階にある点（生体特徴量自体は変更不能なためPBI登録情報の再発行・失効運用も別途設計が必要）というトレードオフを評価する必要がある。
- **ERC-7710 / ERC-7303（いずれも Draft）**
  Web3領域では [ERC-7710](https://eips.ethereum.org/EIPS/eip-7710) や [ERC-7303](https://eips.ethereum.org/EIPS/eip-7303) のようにオンチェーンで委任・失効を公開検証可能にする提案がある。いずれも現時点では **Draft** ステータスであり、商用銀行口座のKYC/AMLや勘定系残高との連携には銀行ゲートウェイ統合が前提となる。

#### 3. 参照系データ汚染（ゼロクリック攻撃）を含むUXの3階層設計

実務ではリスクと操作種別に応じて権限を3階層に分ける。

1. **参照系（Read-only）— 明細経由の間接プロンプトインジェクション対策が必須**
   残高・明細照会は短命トークン＋RARの口座・期間絞りで再認証を減らせる。ただし攻撃者が被害者口座へ1円だけ振り込み、振込依頼人名や摘要欄にプロンプトインジェクションを仕込むゼロクリック攻撃に注意が必要だ。**銀行APIから得た自由記述テキスト（依頼人名・摘要）も非信頼入力として扱い、外部送信経路の遮断とスコープ分離（残高のみ vs 摘要付き明細）を徹底する。**
2. **事前枠委任（Bounded Autonomy）**
   自動送金は「事前登録ホワイトリスト宛先（`beneficiaryId`）＋参照番号（`remittanceReference`）固定＋期間累計上限」に限定する。枠内の意味的誤送金リスクが残るため、変動額の支払いでは真正な請求データ照合または許容できる上限額の設定を要する。
3. **高リスク操作・不特定宛先の購買（下書き止め＋帯域外強認証）**
   高額送金、新規受取人追加、認証設定変更、ローカルPC Agentからの要求は下書き作成（Draft）までとし、銀行公式アプリのTrusted Surface上でDynamic Linking付きWebAuthn承認を行わせる。

### 層4：強整合台帳による失効・Kill Switch・双方検証可能な監査証跡

第四の層は、Wells Fargo 15(f)の「失効の不可視性」を技術的に解消する層である。ここでは「非同期通知の罠」と「標準仕様の限界」を直視した設計が求められる。

#### 銀行内の送金判定に非同期 SSF / CAEP を使わない（同期台帳照会へ統一）

OpenID Shared Signals Framework（SSF / CAEP）はイベント伝播プロトコルであり、**[RFC 7009 §2.1](https://www.rfc-editor.org/rfc/rfc7009.txt)** もサーバー間の伝播遅延（propagation delay）が生じ得ることを明記している。

もしZone Cが「失効時刻 `revoked_at`」入りの銀行署名付きレシートを顧客へ返した直後、Zone Dへの非同期通知が遅延している隙に送金が通れば、銀行は「自ら署名した失効時刻より後に送金を許した」証拠を顧客へ渡したことになり法的に致命傷となる。したがって、**同一銀行内のZone CとZone Dの間は単一の強整合「同意・残枠・失効台帳」を送金トランザクション内で同期照会（照会不能時は fail-closed で停止）し、原子的CASで処理する**。SSF / CAEPの用途は外部Agent事業者や加盟店への組織間通知に限定する。

#### 失効経路の一本化と「銀行署名付き失効レシート」（本稿の独自拡張提案）

RFC 7009は失効要求エンドポイントを定めるが、**§2.2の応答は原則空の `200 OK`（無効トークンでも200）** であり署名付きレシートを返さない。また侵害されたAgentに失効呼び出しを任せると、UI上だけ解除済みと偽装されたり、失効直前に後日実行の「予約振込」を仕込まれたりする危険がある。

そこで、**失効の正規経路を顧客が銀行ポータル／公式アプリへ直接認証して行う操作に一本化**し、台帳更新完了時に銀行が検証可能な **失効レシート（JWS / COSE形式）** を発行する拡張設計を提案する。

- **レシートに含める要素**: `revocation_id`、`consent_id`（全派生トークンの一括失効保証）、壁時計時刻 `revoked_at`、単調増加の **`ledger_seq_no`**、未執行予約振込の取消結果（`pending_transfers_cancelled`）、署名鍵識別子 **`kid`**。
- **長期検証への備え**: Reg EやUCC 4Aの紛争は数か月〜数年後に起き得るため、過去の公開鍵履歴（JWKSアーカイブ）と外部タイムスタンプ（TSA等）を法定保存期間維持する。
- **証明境界の明示**: レシートが保証するのは「台帳上で当該 `ledger_seq_no` 以降の新規認可・未執行予約を停止した事実」であり、**失効受付前に勘定系で確定済みの送金は取消不能**である。これはPNC 12/19発効版（p.10 `Changing or Ending Access`）が明示した「受領後の処理機会」「既受付指示の非遡及」「Agent側保持データの別途終了」という3つの境界に対応する。
- **可用性トレードオフ**: 台帳照会不能時のfail-closedは、障害時に正当な給与・請求支払いも遅延させ得るという可用性とのトレードオフを伴う。

#### オラクル攻撃を抑止する銀行起点 Kill Switch と不変監査ログ

汚染されたAgentが金額を変えながら連続送信し、RAR上限額を二分探索で探るプロービング（オラクル攻撃）を防ぐため、Zone Dのポリシー拒否連続をリアルタイム異常検知へ接続する。閾値超過時はZone Cの当該同意を自動凍結する **銀行起点のKill Switch** とZone Aへの即時アラートを連動させる。

すべての実行・拒否は `sub`、`client_id`/`act`、`consent_id`、`ledger_seq_no`、`Idempotency-Key`、`rar_digest` とともに不変監査ログへ記録する。

### 規約の課題 × アーキテクチャ要素 × 証明できること

| 米銀規約の課題 | 対応するアーキテクチャ要素 | 双方で検証できるようになる技術的事実 |
| --- | --- | --- |
| **人間とAgentの区別がつかない**（10万ドル報道・Wells Fargo 15(g)） | 登録済み `client_id` / Attestation ＋ FAPI 2.0 Auth Code（下流再委任のみ RFC 8693 `may_act`） | 「本人の操作」ではなく「どの登録済みAgentが誰の代行として要求したか」 |
| **トークン単体漏えい時の不正利用**（Citi Section Hの一部） | FAPI 2.0（PAR RFC 9126 ＋ DPoP RFC 9449 / mTLS RFC 8705）＋ Egress Proxy / HSM鍵隔離 | 秘密鍵を持たない第三者からのリプレイが銀行側で拒否された事実（※事業者丸ごと侵害は別途対策要） |
| **スコープ内の権限逸脱・二重送金**（Wells Fargo 15(e)・更新系拡張時） | RAR独自プロファイル（`beneficiaryId`・`remittanceReference`・期間累計上限）＋ 強整合台帳CAS ＋ Dynamic Linking | 事前に確認・同意した境界条件と実リクエストの一致（枠外・二重実行は遮断） |
| **失効の証拠が顧客側にない**（Wells Fargo 15(f)） | 銀行直接認証による一括失効 ＋ 同期台帳照会 ＋ **銀行署名付き失効レシート（独自拡張）** | 台帳上のどの時点（`ledger_seq_no`）で代理権と未執行予約が停止されたか |

> [!IMPORTANT] 「事実の検証可能性」と「損失の配分」は別問題
> 技術的証跡が揃うことは納得できる責任分界の**必要条件**だが、十分条件ではない。「枠内の意味的誤送金（1万円の請求に4万円送金）」が起きた場合、本人署名付きのRAR／Mandateはむしろ銀行側が「同意条件どおりに処理した」と主張する根拠にもなり得る。技術設計と並行して、以下の契約・補償ルールを別途合意しておく必要がある。
> - 失効前にAgentが取得済みの残高・明細データの二次漏えい時の責任（銀行の失効APIでは消去不能）
> - 銀行台帳障害やAgent事業者侵害時の損失負担割合
> - 枠内誤送金における補償上限や救済手順

## 日米比較と実務チェックリスト

### 米国Section 1033停滞 vs 日本の電子決済等代行業

米国で2026年秋に「規約による自衛」が一斉に噴出した背景には、規制停滞の構造がある。ドッド＝フランク法に基づくCFPBの個人金融データ権利規則（**Section 1033**）は2024年10月22日に最終化されたものの、銀行業界団体の提訴を受け、CFPBは2025年8月22日に見直しに向けた事前規則制定通知（ANPR）を公表し、2025年10月29日には連邦地裁が遵守期限を停止した。公式オープンバンキングAPIの義務化が足踏みする中でAIエージェントが普及し、規約による封じ込めが先行した構図である。

対照的に日本には、2018年施行の改正銀行法に基づく **電子決済等代行業** の枠組みがある。登録制のもと、銀行法第52条の61の10に基づき銀行とFinTech事業者がAPI利用契約を締結し、安全管理措置（FISC安全対策基準等）や損害発生時の補償分担を定めることが義務付けられている（[全国銀行協会：オープンAPIのあり方に関する検討会](https://www.zenginkyo.or.jp/abstract/council/openapi/)）。

[金融庁資料](https://www.fsa.go.jp/common/ronten/202011/03.pdf) および [電子決済等代行事業者協会の自主規制規則（第9章等）](https://www.fapi.or.jp/wp-content/uploads/2020/12/self-regulatory-rules.pdf) が示すとおり、日本でも原則はAPI接続への移行を促しつつ、銀行との契約に基づくスクレイピングを暫定・個別管理対象として枠内に位置づけてきた。不正払戻し時の補償は、**預金者保護法** および全銀協の「インターネットバンキングにおける預金等の不正な払戻しに関する申し合わせ」（個人の重過失基準や法人口座の原則対象外など）がベースとして参照される。

ただし、**日本にも実務上の壁と死角がある**。国内オープンAPIは現状では参照系が中心であり、更新系（振込）APIの普及度やFISC基準適合のコストは汎用AIエージェント開発者にとって高い壁になる。そのため次の3形態を混同せずに扱う必要がある。

1. **登録・銀行契約済みの電子決済等代行業者**: APIまたは契約済み接続と補償ルールが定まっている。
2. **外部クラウド型の汎用AIエージェントへのID/PW預託**: 登録・契約外の第三者への認証情報提供に該当しやすく、各行の約款違反・重過失認定により補償対象外となるリスクが高い。
3. **本人端末内ローカル完結のブラウザ自動操作**: 第三者サーバーへの提供とは性質が異なるものの、個別銀行の自動操作禁止条項や認証情報管理義務違反、プロンプト汚染時の帰責が未整理である点は米国と共通する。

### 段階導入を前提とした実務チェックリスト

> [!TIP] 最初から4層すべてを実装する必要はない
> 取引量や事故損失の規模が見えない初期フェーズでは、**「まずは参照系API＋送金下書き作成だけを自動化し、最終承認・実行は既存の銀行アプリ／承認画面へ残す」** 段階導入の方が投資対効果（ROI）において合理的である。

チェックリストは、①今日から着手できる現実解と、②中長期ロードマップの2段階に分けて整理する（エージェント側のサンドボックス隔離や評価の考え方は、[Harness Engineeringの記事](/2026/09/22/harness-engineering/) および [Agent評価の記事](/2026/09/22/agent-evaluation-debugging/) の決定論的境界チェックの原則とも接続する）。

#### 1. 今日から単独で実施できる項目（段階導入フェーズ）

- **金融機関の設計者向け**:
  - [ ] パスワード共有・スクレイピング前提から、承認済みOAuth接続への移行方針を明文化しているか（実行権のない下書きAPI＋公式アプリ帯域外承認の導線を含む）
  - [ ] 現行OAuth APIや送金機能に、受取人制限・1回／日次限度額・取引別強認証を確実に掛けているか
  - [ ] 個人口座と法人口座（UCC 4A / 国内法人約款）で、AIエージェント利用時の責任分界と利用規約の適用範囲を切り分けているか
- **資産管理・経理AIエージェント開発者向け**:
  - [ ] 顧客の銀行ID/PW・OTPを収集・保存・プロンプト注入する設計を完全に排除しているか
  - [ ] DPoP鍵やOAuthトークンをLLMサンドボックス外（HSM/KMS・Egress Proxy）に隔離し、ユーザー単位のセッション境界を設けているか
  - [ ] 銀行明細の依頼人名・摘要欄を非信頼入力として扱い、外部送信ツール遮断と残高／明細スコープ分離を行っているか
  - [ ] 更新系は当面「下書き作成止め」とし、銀行公式アプリの承認画面へ引き渡す構成にしているか

#### 2. 銀行・標準化と協調して進める中長期ロードマップ項目

- **金融機関・基盤アーキテクト向け**:
  - [ ] **FAPI 2.0（PAR + PKCE + DPoP/mTLS + 短命トークン）＋ WebAuthn Dynamic Linking** による本人確認と取引内容の暗号学的結合
  - [ ] **OAuth 2.0 RAR独自プロファイル ＋ 強整合台帳での同期照会・原子的CAS・`Idempotency-Key`**
  - [ ] **顧客直接認証による一括失効（派生トークン・未執行予約取消）** と、本稿提案の **「銀行署名付き失効レシート（`ledger_seq_no`/`kid`付＋JWKS長期保存）」** および異常時Kill Switch
  - [ ] **法人口座向けの複数承認（Dual Control）＋ 退職連動失効**、および **AP2 v0.2** 等を介した外部商取引連携
- **AIエージェント開発者向け（銀行API整備に合わせて対応）**:
  - [ ] **FAPI 2.0 クライアント登録・Attestation・DPoP対応** と、必要に応じた **RFC 8693（`may_act`＋RAR単調縮小）** の下流再委任制御
  - [ ] **失効状態・レシート・委任上限をユーザーへ可視化** し、枠内誤操作時の補償ルールを自社規約で明示しているか

## まとめ

2026年秋のCiti・Wells Fargo・Chase・PNCによる規約改定は、金融機関の単なる過剰反応ではない。**「クレデンシャル共有モデルでは誰が何を委任し、いつ取り消したかを誰も証明できない」という構造的限界の露呈**であり、Regulation EやUCC § 4A-202(b)との法的衝突も未決着のまま残っている。

参照中心のChase型APIだけでは自律決済を満たせず、粗いOAuthスコープのまま更新系を開放してもプロンプト汚染による誤送金は防げない。今日から着手できる「参照系＋下書き止め＋銀行アプリ承認」を足場に、本格自律実行へ向けて次の4層をセットで積み上げることが現実的な解となる。

1. **識別分離（層1）**: FAPI 2.0 Auth Codeで `sub` と `client_id` を分離する（下流再委任のみ RFC 8693）。
2. **送信者制約（層2）**: PAR・DPoP/mTLS・WebAuthn Dynamic Linkingでトークン漏えいと内容差し替えを防ぐ。
3. **細粒度強制と署名委任（層3）**: RAR独自プロファイル＋強整合台帳の原子的CASで上限を有界化し、外部商取引はAP2 v0.2等で補完する。
4. **同期失効と補償合意（層4）**: 銀行直接認証による同期失効・Kill Switch・署名付き失効レシート（独自拡張）を備え、枠内誤送金等の補償ルールを合意する。

## 参考資料

### 一次規約・調査・法令（米国・日本）

- [Wells Fargo Online Access Agreement（2026年11月24日発効版）](https://www.wellsfargo.com/online-banking/online-access-agreement/)
- [Wells Fargo: We Are Updating Our Online Access Agreement](https://www.wellsfargo.com/mobile-online-banking/updates/)
- [Citi Online User Agreement（印刷版・Section H）](https://www.citi.com/tandc/view-printable-version)
- [Citibank Online: Agreement for Online Funds Transfers（Section 4）](https://online.citi.com/JRS/forms/wire_xfrs_tsandcs.html)
- [JPMorgan Chase Digital Services Agreement（PDF・Section 9）](https://www.chase.com/content/dam/legal-agreements/library/en/dsa_la/versions/dsa_la.pdf)
- PNC Bank Digital Services Agreement（Version Effective 12/19/2026、pp.4–5・8–10・67–68、一次PDF原文で確認）
- [Federal Reserve Bank of Dallas: Banking Conditions Survey Special Questions（November 2026）](https://www.dallasfed.org/research/surveys/bcs/specquest/2026/bcs2607sq)
- [12 CFR § 1005.2（Regulation E Definitions / Cornell LII）](https://www.law.cornell.edu/cfr/text/12/1005.2)
- [15 U.S.C. § 1693l（EFTA Waiver of Rights / Cornell LII）](https://www.law.cornell.edu/uscode/text/15/1693l)
- [UCC § 4A-202（Authorized and Verified Payment Orders / Cornell LII）](https://www.law.cornell.edu/ucc/4A/4A-202)
- [金融庁：電子決済等代行業に関する接続契約状況等（2020年11月）](https://www.fsa.go.jp/common/ronten/202011/03.pdf)
- [全国銀行協会：オープンAPIのあり方に関する検討会](https://www.zenginkyo.or.jp/abstract/council/openapi/)
- [一般社団法人電子決済等代行事業者協会：自主規制規則](https://www.fapi.or.jp/wp-content/uploads/2020/12/self-regulatory-rules.pdf)

### 報道・解説

- [Wells Fargo's AI Agent Terms and Regulation E（Captain Compliance）](https://captaincompliance.com/news/wells-fargo-ai-agent-revocation-liability-regulation-e/)
- [Citi Says Customers Are Responsible When AI Banking Agents Go Rogue—Even After a Hack（Decrypt）](https://decrypt.co/383677/citi-customers-responsible-ai-banking-agents-rogue-hack)
- [Citi Cautions Customers Against Using Third-Party AI Agents（PYMNTS）](https://www.pymnts.com/news/artificial-intelligence/2026/citi-cautions-customers-against-using-third-party-ai-agents/)
- [Wells Fargo Wants Proof You Revoked Your AI Agent（The Insumer Model / Substack）](https://insumermodel.substack.com/p/wells-fargo-wants-proof-you-revoked)
- [【解説】米銀がAIエージェントの取引を「本人の承認」に Regulation Eとの境目（innovaTopia）](https://innovatopia.jp/tech-economy/tech-economynews/121467/)

### 技術標準・仕様・関連記事

- [Agent Payments Protocol（AP2 v0.2 Specification）](https://ap2-protocol.org/ap2/specification/)
- [日立製作所：AIエージェントへの「本人の委任」を証明する委任証明技術を開発（PoHD、2026年11月17日）](https://www.hitachi.com/ja-jp/press/articles/2026/11/1117b/)
- [OpenID FAPI 2.0 Security Profile（Final, 2025年2月22日）](https://openid.net/specs/fapi-security-profile-2_0-final.html)
- [RFC 8693: OAuth 2.0 Token Exchange](https://www.rfc-editor.org/rfc/rfc8693)
- [RFC 9396: OAuth 2.0 Rich Authorization Requests](https://www.rfc-editor.org/rfc/rfc9396)
- [RFC 9126: OAuth 2.0 Pushed Authorization Requests](https://www.rfc-editor.org/rfc/rfc9126)
- [RFC 9449: OAuth 2.0 Demonstrating Proof of Possession (DPoP)](https://www.rfc-editor.org/rfc/rfc9449)
- [RFC 8705: OAuth 2.0 Mutual-TLS Client Authentication and Certificate-Bound Access Tokens](https://www.rfc-editor.org/rfc/rfc8705)
- [RFC 7009: OAuth 2.0 Token Revocation](https://www.rfc-editor.org/rfc/rfc7009)
- [ERC-7710: Smart Contract Delegation（Draft）](https://eips.ethereum.org/EIPS/eip-7710)
- [ERC-7303: Token-Controlled Token Circulation（Draft）](https://eips.ethereum.org/EIPS/eip-7303)
- [AI Agentの品質はモデルだけでは決まらない — Harness Engineeringとは何か](/2026/09/22/harness-engineering/)
- [AI Agentの評価を「スコアリング」から「デバッグ」へ — どこで最初に壊れたかを評価する](/2026/09/22/agent-evaluation-debugging/)
