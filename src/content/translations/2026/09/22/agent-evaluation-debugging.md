---
pubDatetime: 2026-12-13T00:02:00+09:00
title: "From Scoring to Debugging AI Agents: Finding Where Multi-Turn Runs First Break"
description: "Improving multi-turn AI agents takes more than a success rate. How outcome and behavioral evaluations, execution traces, root cause attribution, and CI regression tests fit together."
timezone: "Asia/Tokyo"
tags:
  - AI Agent
  - Agent Evaluation
  - Observability
  - Testing
  - CI/CD
---

Part 1: [Harness Engineering: How to Test the System Around an AI Model](/en/2026/09/22/harness-engineering/)

The standard baseline metric in AI agent evaluation is the task success rate: a binary judgment (Pass or Fail) of whether the agent completed the assigned task.

For a coding agent, that usually means checking final outcomes such as:

- Whether the target issue was resolved properly.
- Whether the test suite passed in full.
- Whether the resulting pull request met the requirements.

This outcome check is essential for measuring acceptance criteria and milestone progress. However, when an agent autonomously selects tools across long, multi-turn runs, a single pass/fail rate does not tell you enough to improve the system.

Suppose a five-turn run fails on turns 2 through 5. That does not mean the agent has four independent bugs. It may have passed a bad argument to a tool on turn 2, and turns 3 through 5 may have failed because they built on that broken state.

In that situation, turn 2 is the place to inspect first. Improving multi-turn agents requires knowing not just **how many turns failed**, but **where the run first broke and how the error propagated**.

## Agent failures propagate across turns

Just as upstream faults ripple downstream in conventional software, an agent that carries prior history into subsequent decisions propagates earlier mistakes.

Consider a travel-planning agent:

![Travel agent: one error propagates to later turns](../../../../../assets/diagrams/evaluation-cascade-en.svg)

If turn 2 passes the wrong date parameter to a tool, turn 3 searches hotels on that wrong date, turn 4 constructs an itinerary around invalid results, and turn 5 delivers a broken answer to the user.

Aggregated by turn, the numbers look like this:

| Turn | Outcome | Relationship to cause                    |
| ---- | ------- | ---------------------------------------- |
| 1    | OK      | Destination confirmed properly           |
| 2    | NG      | Wrong date parameter (Root Cause)        |
| 3–5  | NG      | Propagated from turn 2's error (Cascade) |

Only one of five turns passed, giving a 20% turn-level pass rate, while the overall travel-planning task failed. Those are two different units of aggregation.

Crucially, there are not four separate bugs here—there is a single root cause on turn 2. Turns 3 through 5 are secondary cascade failures caused by the earlier mistake.

Investigating turn 2 first avoids wasting time debugging the same root cause four separate times. At the same time, adding validation and recovery to later turns can still help contain the blast radius.

## AWS's Agent Evaluation Metric

AWS introduced the [Agent Evaluation Metric (AEM)](https://aws.amazon.com/blogs/machine-learning/agent-evaluation-metric-for-multi-turn-conversations/) for multi-turn conversations specifically to separate root causes from cascading failures.

AEM inspects execution logs turn by turn and classifies failure types rather than stopping at a binary pass/fail result. Doing so depends on ground-truth expectations for responses and tool calls—in AWS's approach, human-authored or human-reviewed reference data is compared against actual outputs for accuracy and completeness. Collecting logs alone does not automatically tell you what was right or why it broke.

For turns involving tool actions, AEM defines failure categories such as:

- `tool_mismatch`: choosing a tool that does not fit the context.
- `action_mismatch`: performing the wrong action.
- `missing_parameters`: omitting required parameters.
- `extra_parameters`: passing unexpected parameters.
- `inconsistent_parameter_values`: supplying semantically invalid parameter values.

One particularly useful category is `prior_action_failed`, which explicitly marks a turn that failed not because of its own reasoning or tool choice, but **because an earlier action failed**.

Adapting the illustrative output from AWS's post (not a fixed API specification), an evaluation summary can look like this:

```json
{
  "first_failure_turn": 2,
  "root_cause": "inconsistent_parameter_values",
  "root_cause_count": 1,
  "cascading_count": 3
}
```

A "20% turn pass rate" gives you no starting point. Knowing that turn 2 failed and cascaded into three subsequent turns immediately narrows where to look: check the prompt or tool schema at turn 2 and decide what fix is needed.

## Three layers of agent evaluation

To connect harness engineering with turn-level evaluation, it helps to separate evaluation into three distinct layers.

### Layer 1: Outcome Evaluation

This layer checks the final deliverable of the system: **did the agent satisfy the user's goal?**

- Was the assigned issue fixed?
- Did the full test suite pass?
- Did the final response accurately answer the request?
- Did the target task finish cleanly?

End-to-end benchmarks and task success rates live here. They are mandatory for acceptance criteria, yet they cannot explain what broke inside a multi-turn run.

### Layer 2: Behavioral Evaluation

This layer checks whether the agent followed expected rules and procedures along the way:

- Did it choose appropriate tools for the situation?
- Did it run the required validator after editing code?
- Did it avoid unauthorized commands or disallowed actions?
- Did it supply required parameters accurately?

Behavioral evaluation ties directly into harness engineering. When you modify prompts or harness controls, it catches regressions in process discipline that outcome checks alone can miss.

### Layer 3: Root Cause Attribution

In multi-turn runs, this layer determines which action failed first and how that failure propagated downstream.

![Tracing outcomes back to the root cause](../../../../../assets/diagrams/evaluation-attribution-en.svg)

By tracing logs backward from the final failure, you separate secondary cascades from the initial fault. That moves evaluation from simple **failure detection** to **failure diagnosis**.

Keep in mind that identifying the first failing turn is not the same as proving the implementation root cause. Earlier instructions or context supplied before that turn may have caused the error, so verify your hypothesis against dependencies and a reproducible test case.

With all three layers in place, agent evaluation evolves from a scoring report into a practical debugging foundation.

## Lowering the failure rate is not enough on its own

Suppose a coding agent's task success rate rises from **72% to 78%**. If you cannot tie that gain to specific changes, you cannot reproduce it reliably. Conversely, if the score drops from **78% to 74%** without visibility into what broke, you cannot pick the right fix—whether the regression came from a model update, a tool schema change hurting parameter accuracy, or missing context.

Improving an agent continuously requires analyzing **failure distributions** instead of relying on a single aggregate score.

The table below is a fictional illustration rather than measured production data, classifying individual failing turns against the total number of turn failures:

| Failure Type                    | Share | What to examine                              |
| ------------------------------- | ----: | -------------------------------------------- |
| `tool_mismatch`                 |   12% | Tool selection logic or descriptions         |
| `missing_parameters`            |    8% | Missing required tool parameters             |
| `inconsistent_parameter_values` |   31% | Parameter value generation or schema clarity |
| `prior_action_failed`           |   38% | Propagation from earlier failed actions      |
| `other`                         |   11% | Other unexpected failures                    |

Even if `prior_action_failed` accounts for 38% of failures, a summary table alone cannot tell you which upstream errors triggered those cascades—nor can you assume fixing the 31% parameter errors will eliminate all of them.

Inspect individual traces to map dependencies between initial faults and downstream cascades, prioritize fixes by blast radius, user impact, and repair cost, and re-evaluate afterward to verify the effect. Do not dismiss secondary failures as noise either: users still experience them, so downstream validation and recovery are worth designing too.

## Evaluation requires execution traces

To support this level of diagnosis, logging only final responses is not enough.

You need to record inputs, outputs, tool calls and results, state transitions, and validation checks to the extent needed for root-cause analysis. That observable execution record is an **execution trace**—and it does not depend on capturing a model's private chain of thought.

Because tool arguments and return values can contain PII or secrets, design trace collection carefully with field filtering, masking, access controls, and retention limits.

| Step           | Examples of what to record in a trace |
| -------------- | ------------------------------------- |
| Turn 1         | Tool A arguments and execution result |
| Turn 2         | Tool B arguments and execution result |
| Turn 3         | Tool C arguments and execution result |
| Final Response | Final response returned to the user   |

Agent observability and agent evaluation read the same execution traces for different questions:

| Perspective on the same trace | Question asked                                   |
| ----------------------------- | ------------------------------------------------ |
| Observability                 | What happened during execution?                  |
| Evaluation                    | Did that behavior meet the system specification? |

As agent evaluation matures, observability stops being just an incident dashboard and becomes core infrastructure for quality assurance and automated testing.

## Detect regressions in CI

Even with root-cause diagnosis in place, checking dashboards manually will not catch regressions before they reach users.

The evaluation pipeline needs to run in CI/CD. AWS's reference architecture pairs [Amazon Bedrock AgentCore Evaluations with GitHub Actions](https://aws.amazon.com/blogs/machine-learning/automated-agent-evaluation-with-amazon-bedrock-agentcore-and-github-actions/) to run automated evaluations whenever pull requests touch:

- System prompts
- Foundation models
- Tool definitions and implementations
- Agent control code

![CI quality gate evaluating a pull request](../../../../../assets/diagrams/evaluation-ci-en.svg)

Running evaluations as a CI quality gate catches regressions covered by your test cases before release. Because pre-merge checks cannot anticipate every novel input or evaluator error, keep monitoring production traces alongside CI gates—just as conventional software combines unit and integration tests with production telemetry.

## Agent evaluation connects observability and CI

Putting everything together yields a continuous feedback loop:

![Improvement cycle validating harness changes](../../../../../assets/diagrams/evaluation-loop-en.svg)

When a failure is observed, trace analysis pinpoints the root cause, a regression test captures that failure pattern, the harness is updated, and CI ensures future changes do not reintroduce the bug.

Once that loop runs continuously, evaluation stops being a one-off benchmark score and becomes a practical engineering process for improving production reliability.

## From scoring to debugging

Discussions around AI agents often gravitate toward model benchmark scores and aggregate accuracy rates. In production, improving an agent requires knowing **why** a run failed—and in multi-turn workflows, separating the first broken step from everything that broke afterward.

Evaluate outcomes and behaviors, diagnose root causes from traces, turn real failures into regression tests, and gate harness changes in CI. Benchmarks compare models, tests verify invariants, and debugging traces down causes; effective agent evaluation connects all three into one workflow.

## References

- [AWS — Agent Evaluation Metric for multi-turn conversations](https://aws.amazon.com/blogs/machine-learning/agent-evaluation-metric-for-multi-turn-conversations/)
- [AWS — Automated agent evaluation with Amazon Bedrock AgentCore and GitHub Actions](https://aws.amazon.com/blogs/machine-learning/automated-agent-evaluation-with-amazon-bedrock-agentcore-and-github-actions/)
- [Google Developers Blog — The Anatomy of Harness Engineering: How to Evaluate, Iterate, and Guard AI Coding Agents](https://developers.googleblog.com/the-anatomy-of-harness-engineering-how-to-evaluate-iterate-and-guard-ai-coding-agents/)
