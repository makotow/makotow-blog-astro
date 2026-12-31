---
title: "MCPの応答が消えたとき、もう一度呼んでよいか — 二重実行を防ぐ操作IDと状態照会"
pubDatetime: 2026-12-31T10:00:00+09:00
timezone: Asia/Tokyo
lang: ja
draft: false
featured: false
tags:
  - ai-agent
  - mcp
  - reliability
description: "MCPのツール呼び出しで応答だけが失われたら、再実行してよいのか。2026-07-28版の仕様を確認し、100件の模擬送金で再送、状態照会、操作IDによる重複排除を比べる。"
---

Agentに「取引先へ1,000円送金して」と頼んだ。MCPサーバーのツールが呼ばれ、台帳に1行書き込まれる。その直後に接続が切れ、結果は返ってこなかった。

Agentから見えるのは「応答がない」ことだけだ。送金前に失敗したのか、送金後に応答が消えたのかは区別できない。もう一度呼べば、2回送金するおそれがある。やめれば、1回も送金していないおそれがある。

## 切断は「キャンセル」だが「取り消し」ではない

MCPの[2026-07-28版](https://modelcontextprotocol.io/specification/2026-07-28/changelog)では、通信が途中で切れたときの扱いが変わった。Streamable HTTPから、切れたストリームを`Last-Event-ID`で再開する仕組みがなくなった。応答を失ったリクエストをやり直すなら、新しいリクエストIDで送り直す。

さらにStreamable HTTPでは、クライアントの切断を[キャンセルとして扱う](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/cancellation)ことがサーバーの義務になった。ただし、処理を止めること自体は推奨（SHOULD）にとどまり、処理がすでに終わっている場合やキャンセルできない場合は無視してよい。完了した書き込みを元に戻すという規定は、確認した範囲にはなかった。

[ツールの仕様](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)も、応答が失われた場合は「ツールがすでに実行された可能性があり、再度呼ぶと効果が繰り返されうる」と注意している。

再実行の判断材料としては、ツールに付ける`idempotentHint`がある。同じ引数で何度呼んでも追加の影響がない、という印だ。既定値は`false`で、信頼できるサーバーのものでなければ判断に使ってはいけない。そして、これは性質の申告であり、重複を防ぐ機能ではない。変更履歴・通信・ツール・キャンセル・スキーマの各ページを調べたが、重複排除用のキーは定義されていなかった。

二重実行を防ぐ仕組みは、ツールを作る側が用意する必要がある。

## 100件の送金で、30件の応答を消す

ローカルのHTTPサーバーに模擬の台帳を置き、送金を100件実行した。各リクエストには、その送金依頼を特定する操作ID（冪等キー）を付けている。そのうち30件で、次の3種類の失敗を10件ずつ起こす。

- **処理前の切断**：処理が始まる前に接続が切れ、台帳には書かれない。
- **書き込み直後の切断**：台帳へ書き込んだ直後に切れ、応答だけが消える。
- **処理の遅延**：処理が遅くクライアントが先に諦めるが、サーバーは約0.1秒後に書き込みを終える。

3つ目は、サーバーがキャンセルに気付かず処理を続けるケースにあたる。クライアントからは、どれも同じ「応答なし」に見える。

![処理前の切断、書き込み直後の切断、処理の遅れによる時間切れは、台帳の状態が違ってもAgentからは同じ応答なしに見える](../../../../../assets/diagrams/mcp-retry-same-silence.svg)

最初の5方式の結果は次のとおり。再送はどれも1回だけで、2回目の通信は失敗させていない。

| 応答がないときの動作 | 送金漏れ | 二重送金 | 送金の呼び出し | 照会 |
| --- | ---: | ---: | ---: | ---: |
| 何もしない | 10 | 0 | 100 | 0 |
| そのまま再送 | 0 | 20 | 130 | 0 |
| すぐ照会し、記録がなければ再送 | 0 | 10 | 120 | 30 |
| 0.3秒待って照会し、記録がなければ再送 | 0 | 0 | 110 | 30 |
| 同じ操作IDで再送し、サーバーで重複排除 | 0 | 0 | 130 | 0 |

## 「記録がない」は「実行されていない」ではない

すぐに照会する方式では、10件が二重送金になった。すべて、処理が遅かったケースだ。宛先と金額だけで台帳を探すと、同じ相手への過去の送金と区別できないため、実験の照会も操作IDで完了記録を引いている。しかし照会した時点では、その操作の完了記録がまだ書かれていない。それを「未実行」と読み替えて再送したあと、最初の処理も書き込みを終えた。

![最初の処理が続いている間に照会して記録なしと判断し、再送した結果、台帳に2行書き込まれる流れ](../../../../../assets/diagrams/mcp-retry-status-race.svg)

0.3秒待つと、二重送金は消えた。ただし、この実験では最初の処理が0.3秒以内に終わると分かっている。実際の業務処理に、そう言い切れる上限があるとは限らない。

照会を使うなら、「記録なし」と「処理中」を分けて返せるようにする。受け付けた時点で操作を記録しておけば、クライアントは再送せずに待てる。それでも、受付の記録より先に照会が届けば「記録なし」になる。照会だけで二重実行を防ぎ切るのは難しい。

## 操作IDで、同じ依頼だと伝える

最後の方式では、照会ツールを挟まず、送金ツール自身が操作ID（冪等キー）で重複を弾くようにした。JSON-RPCのリクエストIDは通信のたびに変わるが、操作IDは「この送金」に対して1つだけ付け、再送でも変えない。

サーバーは、台帳への書き込みと操作IDの記録を同じトランザクションで確定する。記録済みの操作IDが届いたら、送金せずに前回の結果を返す。照会用のツールがなくても、再送だけで漏れも重複も0件になった。20件を同時に送る試験でも、台帳は1行だった。

![リクエストIDは1から2へ変わるが操作IDは同じため、サーバーは記録済みと判断して前回の結果を返し、台帳は1行のままになる流れ](../../../../../assets/diagrams/mcp-retry-operation-id.svg)

同じ操作IDで金額だけ変えた呼び出しには、エラーを返す。黙って前回の結果を返すと、呼び出し側は新しい金額で送金できたと誤解する。

なお、上の図は書き込み確定後に応答だけが消えたケースだ。実験コードでは遅延（`slow`）の待機をロックの外に置いているため、再送側が先に確定し、後から起きた1回目が記録済みの結果を見て重複を避けている。実システムの複数サーバー環境で処理自体に時間がかかる場合、1回目が実行中のうちに再送が届くと、まだ操作IDの記録が確定していない。そのため受付時点で操作IDを「処理中」として確保するか、コミット時の一意制約エラーを捕捉してロールバックし、確定済みの結果を引数照合付きで読み直す設計が必要になる。

## 操作IDがあっても失敗する2つのケース

重複排除を入れたまま、使い方だけを変えた。

| 使い方 | 送金漏れ | 二重送金 |
| --- | ---: | ---: |
| 再送のたびに操作IDを作り直す | 0 | 20 |
| 再送の前に、操作IDの記録が期限切れで消える | 0 | 20 |

どちらも、重複排除がない場合と同じ20件に戻った。

1つ目は、Agentで特に起こりやすいと考えている。操作IDをLLMに作らせると、応答がないのを見たLLMがツールを呼び直すとき、別のIDを付ける可能性がある。IDはLLMの外側で発行したい。たとえば、利用者が送金を承認した時点でホスト側のプログラムが1つ発行し、再送でも同じ値を渡す。

2つ目は保存期間の問題だ。操作IDの記録は、クライアントが再送しうる期間より長く残す。夜中に止まったAgentを翌朝再開するなら、数分の保存では足りない。記録が期限切れで消えた後は、単なるランダムIDだけでは遅れた再送と新規の依頼を区別できない。UUIDv7や`issued_at`などで発行時刻・有効期限を持たせ、保存期間より古い依頼を拒否できるようにする。

## Tasksを使えば解決するか

長い処理には、公式拡張の[Tasks](https://modelcontextprotocol.io/extensions/tasks/overview)がある。サーバーがタスクIDを返し、クライアントは`tasks/get`で状態を確認する。タスクIDを受け取ったあとの切断には、これで対応できる。

ただし、タスクIDを決めるのはサーバーで、クライアントが知るのは最初の応答を受け取ったときだ。その応答が消えると、照会に使うIDがない。一覧を取る`tasks/list`も、2026-07-28版でなくなった。[拡張の仕様](https://github.com/modelcontextprotocol/ext-tasks/blob/main/specification/2026-07-28/tasks.md)を見ても、この場合の復旧手順は見つからなかった。

最初の呼び出しに操作IDを含め、同じIDなら同じタスクを返す。Tasksを使う場合も、この設計は残しておきたい。

## ツールを公開する前に決めること

今回の実験は、台帳と操作IDが同じデータベースにあるから成り立つ。送金の実体が外部の決済APIなら、1つのトランザクションにはまとめられない。外部API側にも重複排除のキーがあるかを確認し、同じ操作IDから作った値を渡す必要がある。

書き込みをするツールでは、少なくとも次の4つを決めておきたい。

- 操作IDを誰が、どの時点で発行するか。
- 操作IDの記録を、業務データと同時に確定できるか。
- 記録をいつまで残すか。操作IDに発行時刻や有効期限を持たせ、保存期間より遅い再送をどう拒否するか。
- 同じIDで引数が違うとき、何を返すか。

応答が消えたとき、Agentに「もう一度やっていいか」を考えさせるより、もう一度やっても安全なツールを渡すほうが確実だと思う。

## 検証コード

Python 3の標準ライブラリだけで動く。JSON-RPCの形を借りた最小の模擬サーバーで、MCP SDKの動作や仕様への準拠を試したものではない。重複排除を有効にしたときは主キー制約付きの`INSERT INTO ops`で記録し、引数不一致はJSON-RPCの`error`として返す。末尾で20件の同時送信と金額変更のエラーも確認する。排他制御は1プロセス内のロックで済ませているため、複数のサーバーで動かすなら、データベース側の一意制約（または受付時の処理中レコード確保）で重複を防ぐ必要がある。

<details>
<summary>retry.py</summary>

```python
"""Lost-response experiment over real HTTP. Python 3, standard library only."""
import json, sqlite3, threading, time
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import count

LOCK, IDS = threading.Lock(), count(1)


class HTTPServer(ThreadingHTTPServer):
    request_queue_size = 64  # default backlog of 5 resets concurrent connections on macOS


class ArgumentConflict(Exception):
    pass


class Server(BaseHTTPRequestHandler):
    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        name, args, fault = req["params"]["name"], req["params"]["arguments"], self.headers["X-Fault"]
        db = self.server.db
        self.server.calls[name] += 1
        if fault == "before":  # connection lost before the work starts
            return self.drop()
        if fault == "slow":  # client times out first; the work still finishes
            time.sleep(0.15)
        try:
            with LOCK, db:  # one transaction for the ledger row and the operation record
                if name == "status":
                    row = db.execute("SELECT result FROM ops WHERE op=?", (args["op"],)).fetchone()
                    payload = {"result": row[0] if row else None}
                else:
                    payload = {"result": self.transfer(db, args)}
        except ArgumentConflict as err:
            payload = {"error": {"code": -32602, "message": str(err)}}
        if fault in ("after", "slow"):  # committed, but the response never arrives
            return self.drop()
        body = json.dumps({"jsonrpc": "2.0", "id": req["id"], **payload}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def transfer(self, db, args):
        op, raw = args["op"], json.dumps([args["to"], args["yen"]])
        if self.server.dedupe:
            row = db.execute("SELECT payload, result FROM ops WHERE op=?", (op,)).fetchone()
            if row:
                if row[0] != raw:
                    raise ArgumentConflict("same op, different arguments")
                return row[1]
            cur = db.execute("INSERT INTO ledger(item, yen) VALUES(?,?)", (args["to"], args["yen"]))
            result = f"receipt-{cur.lastrowid}"
            db.execute("INSERT INTO ops VALUES(?,?,?)", (op, raw, result))
            return result
        cur = db.execute("INSERT INTO ledger(item, yen) VALUES(?,?)", (args["to"], args["yen"]))
        result = f"receipt-{cur.lastrowid}"
        db.execute("INSERT OR IGNORE INTO ops VALUES(?,?,?)", (op, raw, result))
        return result

    def drop(self):
        self.close_connection = True

    def log_message(self, *args):
        pass


def call(port, name, args, fault=""):
    conn = HTTPConnection("127.0.0.1", port, timeout=0.05 if fault == "slow" else 5)
    request = {"jsonrpc": "2.0", "id": next(IDS), "method": "tools/call", "params": {"name": name, "arguments": args}}
    try:
        conn.request("POST", "/", json.dumps(request), {"X-Fault": fault})
        resp = json.loads(conn.getresponse().read())
        if "error" in resp:
            return False, resp["error"]["message"]
        return True, resp["result"]
    except (OSError, ValueError, ConnectionError):
        return False, None
    finally:
        conn.close()


def run(strategy):
    server = HTTPServer(("127.0.0.1", 0), Server)
    server.db = sqlite3.connect(":memory:", check_same_thread=False)
    server.db.executescript("CREATE TABLE ledger(id INTEGER PRIMARY KEY, item, yen); CREATE TABLE ops(op PRIMARY KEY, payload, result);")
    server.calls = {"transfer": 0, "status": 0}
    server.dedupe = strategy in ("same op id", "new op id", "expired record")
    port = server.server_port
    threading.Thread(target=server.serve_forever, daemon=True).start()
    for i in range(100):
        fault = {0: "before", 1: "after", 2: "slow"}.get(i % 10, "")
        args = {"op": f"op-{i}", "to": f"item-{i}", "yen": 1000}
        ok, result = call(port, "transfer", args, fault)
        if ok or strategy == "give up":
            continue
        if strategy == "status first":
            ok, result = call(port, "status", {"op": args["op"]})
            if result:
                continue
        if strategy == "status, wait 0.3s":
            time.sleep(0.3)
            ok, result = call(port, "status", {"op": args["op"]})
            if result:
                continue
        if strategy == "new op id":
            args = {**args, "op": f"op-{i}-retry"}
        if strategy == "expired record":
            time.sleep(0.3)
            with LOCK, server.db:
                server.db.execute("DELETE FROM ops")
        call(port, "transfer", args)
    time.sleep(0.3)  # let abandoned work finish before counting
    rows = [n for (n,) in server.db.execute("SELECT COUNT(*) FROM ledger GROUP BY item")]
    server.shutdown()
    return 100 - len(rows), sum(n > 1 for n in rows), sum(rows), server.calls["transfer"], server.calls["status"]


if __name__ == "__main__":
    print("strategy | missing, doubled, ledger rows, transfer calls, status calls")
    for strategy in ("give up", "resend", "status first", "status, wait 0.3s", "same op id", "new op id", "expired record"):
        print(f"{strategy:18}", *run(strategy))
    s = HTTPServer(("127.0.0.1", 0), Server)
    s.db = sqlite3.connect(":memory:", check_same_thread=False)
    s.db.executescript("CREATE TABLE ledger(id INTEGER PRIMARY KEY, item, yen); CREATE TABLE ops(op PRIMARY KEY, payload, result);")
    s.calls, s.dedupe = {"transfer": 0, "status": 0}, True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    out, a = [], {"op": "op-concurrent", "to": "item", "yen": 1000}
    ts = [threading.Thread(target=lambda: out.append(call(s.server_port, "transfer", a))) for _ in range(20)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("20 concurrent:", set(out), "rows", s.db.execute("SELECT COUNT(*) FROM ledger").fetchone()[0])
    print("other args:", call(s.server_port, "transfer", {**a, "yen": 2000}), "rows", s.db.execute("SELECT COUNT(*) FROM ledger").fetchone()[0])
    s.shutdown()
```

</details>

---

関連記事:

- [AI Agentのキャパシティプランニング — 100件のジョブで状態確認APIの負荷を比べる](/2026/12/26/agent-capacity-planning/)
- [AI Agent Skillsのセキュリティ設計 — Claude Codeの実行制御アップデートから考える4層防御と運用](/2026/11/29/ai-agent-skills-security-design/)
