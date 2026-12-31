---
title: "並列Agentをどこで待たせるか — KVキャッシュ不足を入口制限で防ぐと、誰の待ち時間が縮むのか"
pubDatetime: 2026-12-31T09:00:00+09:00
timezone: Asia/Tokyo
lang: ja
draft: false
featured: false
tags:
  - ai-agent
  - capacity-planning
  - llm-inference
description: "並列Agentのタスクを推論サーバーの手前で待たせると、最後の集約は速くなる。では利用者の待ち時間も縮むのか。論文Cardeaの数値と100タスクの模擬実験で確かめる。"
---

調査を頼むと、Agentが計画を立て、4つのワーカーが並列に調べ、最後に1つの回答へまとめる。画面には「4件の調査が完了」と出ている。ところが、そこから回答の1文字目がなかなか出てこない。

推論サーバーのメモリが足りないと、こういう止まり方が起きる。対策の1つは、新しいタスクを推論サーバーに入れず、手前で待たせることだ。最後の回答は確かに速く始まる。では、依頼してから答えが届くまでの時間も短くなるのだろうか。

## 最後のまとめが、空きメモリの不足にぶつかる

LLMの推論サーバーは、処理中の文脈をKVキャッシュとしてGPUメモリに置く。vLLMではこれが足りなくなると、実行中の呼び出しを追い出して（プリエンプション）領域を空ける。追い出された呼び出しは、あとで計算をやり直す。

並列Agentでは、メモリ不足のしわ寄せが最後の集約に集まる。タスク全体で同時に使うKVキャッシュはワーカーが並列に動く段階のほうが大きいが、最後のまとめは全ワーカーの出力を1回の長い入力として受け取るうえ、全員が終わるまで始められない。いざ始めようとした時点では、ほかのタスクの呼び出しがメモリを埋めている。

2026年12月28日に公開された論文[Thrashing in the KV Cache](https://arxiv.org/abs/2612.45137)は、この状況を無改造のvLLMで測っている。提案手法のCardeaは、同時に進めるタスク数へ上限を設ける。上限を超えたタスクは、計画の呼び出しを送る前にクライアント側で待つ。上限は「KVキャッシュの容量×0.9÷1タスクあたりの使用量」で決める。

![制限なしでは6件すべてがサーバーに入り、他タスクでKVキャッシュが埋まって1のまとめが入る空きがない。入口で待たせると上限を超えた3件は外に並び、キャッシュ内の空きで1のまとめがすぐ始まる](../../../../../assets/diagrams/agent-queue-where-to-wait.svg)

図の件数は説明用だ。タスクは、入口で待つ間はKVキャッシュを使わない。サーバーの中に空きが残るので、まとめの呼び出しが入れる。

## 論文の数字を、待ち時間の種類で分ける

KVキャッシュを2 GiBに絞り、負荷に波をつけた条件で、著者らは次の結果を報告している。比較対象は、到着順に処理するvLLMの既定動作だ。

| 指標 | 既定動作 | Cardea |
| --- | ---: | ---: |
| まとめの1文字目が2秒以内に出たタスク | 68.1% | 99.9% |
| 全体が60秒以内に終わったタスク | 89.8% | 88.3% |

追い出しの回数は97%減った。3つの遅延目標をすべて満たすタスクの割合も、負荷条件全体の平均で20.5ポイント増えた（目標は、まとめの1文字目＝最終呼び出しのTTFTが2秒以内・出力1トークンあたり0.1秒以内・全体が60秒以内）。大きな改善だが、内訳を見ると増えた分は「まとめの1文字目」から来ている。

この「1文字目」は、最後のワーカーが終わった時点から測る。入口で待った時間は入らない。一方、全体の時間には入口の待ちが含まれ（外部ツールの待ちは除く）、60秒以内の割合はほとんど動いていない。論文も、入口の待ちがサーバー内で縮んだ時間を相殺すると説明している。

![まとめの開始待ちはワーカー完了からまとめの1文字目まで、全体の時間は入口の待ちを含む受付から完了まで](../../../../../assets/diagrams/agent-queue-what-is-measured.svg)

つまりCardeaが縮めたのは、主に「調査が終わったのに回答が始まらない時間」だ。

## 100タスクで試す

手元の条件でも同じ傾向が出るかを確かめるため、KVキャッシュの増減と追い出しだけをPythonで計算する簡単な模擬実験を作った。論文の再現ではなく、GPUもvLLMも使わない。

タスクは100件で、20件ずつ60秒おきに届く。1件の中身は、計画・1秒の外部処理・ワーカー4つ・まとめの順だ。約2割のタスクは、ワーカーの入力が長い。乱数を変えた8回分を集計した。

比べたのは、次の3種類の入れ方だ。

- **制限なし**：届いたタスクをすぐ推論サーバーへ送る。
- **固定上限**：同時に進めるタスクを16、8、4件までにする。
- **最大量で予約**：各タスクが最も多く使う瞬間のKV量を足し、容量の9割を超えないようにする。出力長は事前に分かるものとした。

| 入れ方 | まとめの開始待ち p95 | 全体の平均 | 全体の p95 | 60秒以内 | 追い出し |
| --- | ---: | ---: | ---: | ---: | ---: |
| 制限なし | 26.1秒 | 70.0秒 | 89.0秒 | 18.2% | 125.9回 |
| 上限16 | 12.3秒 | 66.0秒 | 100.1秒 | 47.0% | 102.1回 |
| 上限8 | 0.5秒 | 97.4秒 | 157.3秒 | 14.4% | 14.6回 |
| 上限4 | 0.3秒 | 231.4秒 | 415.5秒 | 7.2% | 0.2回 |
| 最大量で予約 | 0.3秒 | 220.4秒 | 402.9秒 | 7.6% | 0.0回 |

「全体」はタスクが届いてからまとめの最後の文字が出るまでで、入口の待ちと1秒の外部処理を含む（外部処理の間も同時実行枠を保持する）。追い出しは100タスクあたりの平均回数だ。

2つのp95を並べると、逆向きに動いているのが分かる。

![入れ方ごとのp95の比較。上限を絞るほどまとめの開始待ちは短くなるが、全体の時間は延びる](../../../../../assets/diagrams/agent-queue-tradeoff.svg)

## 追い出しゼロが、いちばん良いわけではない

上限を8にすると、まとめの開始待ちは26.1秒から0.5秒になった。この列だけを見れば成功だ。しかし全体のp95は89秒から157秒へ延びている。待ち時間が、推論サーバーの中から入口へ移ったうえに増えた。

最大量で予約する方式は、追い出しを完全になくした。その代わり、全体の平均は制限なしの3倍を超える。全タスクが同時に最大量を使うことはまれなのに、その瞬間に備えて場所を空けておくからだ。論文のCardeaが上限の計算に使うのも最大量ではなく、事前の負荷実行で測ったタスクあたり使用量の中央値だった。

良い妥協点に見えるのは上限16だ。60秒以内に終わるタスクは18.2%から47.0%へ増え、平均も少し縮んだ。それでもp95は11秒延びた。早く終わる人が増えた一方で、最後尾の人は前より待っている。20件ごとの間隔を0秒、90秒、120秒に変えても、上限16でp95が縮むことはなかった。

## 条件を変えると、答えも変わる

同じ60秒間隔のまま、上限を16に固定して前提だけを変えてみた。

| 条件 | 制限なし 60秒以内 / p95 | 上限16 60秒以内 / p95 |
| --- | ---: | ---: |
| 基準 | 18.2% / 89.0秒 | 47.0% / 100.1秒 |
| 長い入力なし | 88.4% / 62.4秒 | 76.2% / 74.1秒 |
| KV容量が半分 | 0.0% / 288.1秒 | 0.0% / 251.9秒 |
| KV容量が13倍 | 100.0% / 52.1秒 | 80.0% / 75.8秒 |

KV容量が半分のときは、上限16でp95も縮んだ。反対に、容量が13倍あるのに上限を16のまま固定すると、余計な入口待ちを作るだけになる（論文の式のように容量に比例して上限を広げれば、この待ちは起きない）。長い入力がない条件でも、全体の平均は54.4秒から52.0秒へわずかに縮むものの、制限なしで大半が60秒以内に収まっていたところへ20件中4件の入口待ちが加わるため、60秒以内の割合とp95は悪化した。

追い出しが起きていることは、上限を入れる十分な理由にはならない。この模擬実験では、やり直しの費用と入口で待つ費用のどちらが大きいかで結果が変わった。

なお、処理速度には仮の値を置いている。1ステップ20ミリ秒を基本に、同時実行数と入力の処理量に応じて延ばした。追い出された呼び出しは、共通部分を除いて最初から計算し直す。表の秒数を実機の予測に使ったり、「上限16」をそのまま設定したりはできない。

## 負荷試験で並べて見る数字

[前回の記事](/2026/12/26/agent-capacity-planning/)では、完了を確認するAPIの負荷を数えた。今回は推論の入口だ。どちらも、サーバー側の指標だけでは利用者の待ち時間が見えない。

上限を試すなら、タスクごとに「受付」「最初の推論の開始」「全ワーカーの完了」「まとめの1文字目」「まとめの完了」の時刻を残しておきたい。そのうえで、次の3つを並べる。

- 受付から完了までの平均とp95。入口の待ちを必ず含める。
- ワーカー完了から、まとめの1文字目までのp95。
- 追い出しの回数と、期限内に終わったタスクの割合。

どれを優先するかは、画面の作りにも左右される。ワーカーの進み具合を見せているなら、「あと少し」の状態で止まらないことに価値がある。最後の結果だけを届けるバッチ処理なら、全体の完了時刻のほうが大事だ。なお、外部ツールやAPIの待ちが1秒よりずっと長い環境では、タスクの入口で枠を抑えるとKVキャッシュを使わないまま同時実行枠を空占有してしまう点にも注意したい。

「追い出しが97%減りました」と報告を受けたら、続けて聞きたい。「その間、入口には何人並んでいましたか」。

## 検証コード

Python 3の標準ライブラリだけで動く。前半の`gap=60`の出力が最初の表に、末尾の`sensitivity`出力が条件を変えた表に対応する。`long_share`や`KV`を書き換えて別条件を試すこともできる。

<details>
<summary>simulate.py</summary>

```python
"""Toy token-step simulation of KV-cache pressure. Python 3, standard library only."""
import random
from collections import deque

KV = 35_392  # 37,440 tokens minus one shared 2,048-token prefix
PREFILL = 2_048  # prompt tokens processed per step


def make_tasks(seed, gap, long_share=0.2):
    rng = random.Random(seed)
    tasks = []
    for i in range(100):
        extra = 2_000 if rng.random() < long_share else 256
        outs = [min(800, max(64, int(rng.lognormvariate(5.704, 0.4)))) for _ in range(4)]
        tasks.append({"id": i, "at": i // 20 * gap, "long": extra > 256, "extra": extra, "outs": outs})
    return tasks


def peak(task):
    """Largest KV demand of the task; assumes output lengths are known."""
    workers = sum(712 + task["extra"] + out for out in task["outs"])
    return max(workers, 712 + sum(task["outs"]) + 400)


def simulate(tasks, admit):
    now, preempted, redone = 0.0, 0, 0
    arrivals, gate, queue = deque(tasks), deque(), deque()
    flight, running, timers, left, stats = {}, [], [], {}, {}

    def call(task, stage, prompt, out):
        queue.append({"task": task, "stage": stage, "prompt": prompt, "out": out, "made": 0, "todo": 0})

    while len(stats) < len(tasks) or flight:
        while arrivals and arrivals[0]["at"] <= now:
            gate.append(arrivals.popleft())
        while gate and admit(gate[0], flight):
            task = gate.popleft()
            flight[task["id"]] = task
            task["start"] = now
            call(task, "plan", 512, 200)
        for item in [t for t in timers if t[0] <= now]:
            timers.remove(item)
            for out in item[1]["outs"]:
                call(item[1], "work", 712 + item[1]["extra"], out)
        used = sum(c["prompt"] + c["made"] for c in running)
        while queue and used + queue[0]["prompt"] + queue[0]["made"] < KV:
            c = queue.popleft()
            c["todo"] = c["prompt"] + c["made"]
            used += c["todo"]
            running.append(c)
        budget = PREFILL
        for c in running:
            step = min(budget, c["todo"])
            c["todo"] -= step
            budget -= step
        ready = [c for c in running if c["todo"] == 0]
        # Same policy as vLLM FCFS: evict the most recently scheduled call.
        while used + len(ready) > KV:
            victim = running.pop()
            used -= victim["prompt"] + victim["made"]
            preempted += 1
            redone += victim["prompt"] + victim["made"] - victim["todo"]
            queue.appendleft(victim)
            ready = [c for c in ready if c is not victim]
        now += 0.02 + 0.0002 * len(ready) + (PREFILL - budget) / 10_000
        for c in ready:
            c["made"] += 1
            task, key = c["task"], c["task"]["id"]
            if c["stage"] == "final" and c["made"] == 1:
                stats[key] = {"final_wait": now - task["joined"], "first": now - task["at"]}
            if c["made"] < c["out"]:
                continue
            running.remove(c)
            if c["stage"] == "plan":
                left[key] = 4
                timers.append((now + 1, task))
            elif c["stage"] == "work":
                left[key] -= 1
                if left[key] == 0:
                    task["joined"] = now
                    call(task, "final", 712 + sum(task["outs"]), 400)
            else:
                del flight[key]
                stats[key].update(total=now - task["at"], inside=now - task["start"], long=task["long"])
    return list(stats.values()), preempted, redone, now


def everyone(task, flight):
    return True


def fixed(limit):
    return lambda task, flight: len(flight) < limit


def by_kv(task, flight):
    return peak(task) + sum(map(peak, flight.values())) <= 0.9 * KV


POLICIES = [("no gate", everyone), ("cap 16", fixed(16)), ("cap 8", fixed(8)), ("cap 4", fixed(4)), ("KV peak", by_kv)]


def p95(values):
    return sorted(values)[int(len(values) * 0.95) - 1] if values else 0.0


if __name__ == "__main__":
    for gap in (0, 60, 90, 120):
        print(f"gap={gap}s | policy, final_wait p95, inside mean, total mean, total p95, short p95, long p95, <=60s, <=120s, preempt, redone, makespan")
        for name, admit in POLICIES:
            rows, pre, redo, spans = [], 0, 0, []
            for seed in range(8):
                r, p, d, end = simulate(make_tasks(seed, gap), admit)
                rows += r
                pre += p
                redo += d
                spans.append(end)
            total = [r["total"] for r in rows]
            print(f"{name:8}", *(f"{x:8.1f}" for x in (
                p95([r["final_wait"] for r in rows]), sum(r["inside"] for r in rows) / 800, sum(total) / 800, p95(total),
                p95([r["total"] for r in rows if not r["long"]]), p95([r["total"] for r in rows if r["long"]]),
                sum(t <= 60 for t in total) / 8, sum(t <= 120 for t in total) / 8, pre / 8, redo / 8, sum(spans) / 8)))
    base = KV
    print("\nsensitivity (gap=60s, cap fixed at 16) | case, no-gate mean/p95/<=60s, cap-16 mean/p95/<=60s")
    for label, kv, share in (("baseline", base, 0.2), ("no long", base, 0.0), ("KV // 2", base // 2, 0.2), ("KV * 13", base * 13, 0.2)):
        KV = kv
        stats_pair = []
        for admit in (everyone, fixed(16)):
            rows = [r for seed in range(8) for r in simulate(make_tasks(seed, 60, share), admit)[0]]
            t = [r["total"] for r in rows]
            stats_pair.extend((sum(t) / 800, p95(t), sum(x <= 60 for x in t) / 8))
        print(f"{label:8}", *(f"{x:8.1f}" for x in stats_pair))
    KV = base
```

</details>

---

関連記事:

- [AI Agentのキャパシティプランニング — 100件のジョブで状態確認APIの負荷を比べる](/2026/12/26/agent-capacity-planning/)
- [GKE Agent Substrate入門：エージェントの状態を保ち、待ち時間の計算資源を解放する](/2026/11/24/gke-agent-substrate/)
