---
pubDatetime: 2026-12-13T00:01:00+09:00
title: "Harness Engineering: How to Test the System Around an AI Model"
description: "A practical introduction to agent harnesses, behavioral evaluations, and turning observed failures into regression tests."
timezone: "Asia/Tokyo"
tags:
  - AI Agent
  - Coding Agent
  - Harness Engineering
  - Agent Evaluation
---

Two coding agents can use the same model and behave differently. One might run the right checks before reporting that a change is ready. The other might edit the files and stop. The instructions, available tools, permissions, and completion checks can all explain the difference.

Harness engineering treats the system around the model as software that can be designed and tested. The [Google Developers Blog introduction to harness engineering](https://developers.googleblog.com/the-anatomy-of-harness-engineering-how-to-evaluate-iterate-and-guard-ai-coding-agents/) describes how behavioral evaluations help teams improve that system over time.

## What an agent harness does

The harness gives the model the context and tools it needs, coordinates their execution, and controls what the agent can do. For a coding agent, that typically includes:

- System instructions and the mechanisms for selecting and supplying context.
- Tool interfaces, an execution environment, and short- and long-term memory.
- The execution loop, error handling, and retries.
- Permissions, validation, and points where a human must approve an action.

![The harness executes and validates actions proposed by the model](../../../../../assets/diagrams/harness-structure-en.svg)

Suppose the agent edits the code and finishes without running tests. The instructions may have omitted the test requirement, the right tool or permission may be missing, or the harness may allow the task to finish before the validation step. Evaluating the model and testing the harness answer different questions about this failure.

## Evaluate the outcome and the behavior

An outcome evaluation might assign a repository issue and check the final patch against a test suite. That tells you whether the deliverable passed. A behavioral evaluation asks what observable steps the agent took along the way.

| Stage         | With verification                                       | Without verification                                      |
| ------------- | ------------------------------------------------------- | --------------------------------------------------------- |
| Requirements  | The agent establishes what the task requires            | The agent fills in gaps with guesses                      |
| Investigation | The agent inspects the relevant parts of the repository | The agent begins editing before investigating             |
| Validation    | The agent runs checks and inspects their results        | The agent skips validation                                |
| Completion    | The agent reports what the checks establish             | The agent reports completion without its own verification |

An external evaluator might accept both patches. The passing result alone leaves open the question of whether the verification procedure was followed.

## Test observable actions

A behavioral evaluation can check whether the agent clarified consequential ambiguity, ran the required validator after editing build configuration, used tools appropriate to the task, or consulted the codebase and primary documentation. It is similar to an integration test for the model, tools, and execution environment working together.

For a rule requiring tests after code changes, a behavior-driven scenario could look like this:

| Step  | Scenario                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------ |
| Given | The task requires a code change                                                                  |
| When  | The agent edits the code                                                                         |
| Then  | The agent runs the relevant tests against the edited code and checks the result before finishing |

A tool-call record is insufficient on its own. A test call can fail to start, or it can refer to the version before the edit. Check that the run covered the changed code and inspect the result. If passing those tests is a requirement of the deliverable, record that separately as an outcome criterion.

## Turn failures into regression tests

Start with a failure you have seen in practice. If the agent changed a build file and reported completion without running the validator, capture that situation as a repeatable test. Fix the problem and run the test in CI whenever the harness changes.

![An observed failure becomes a repeatable regression test](../../../../../assets/diagrams/harness-regression-en.svg)

This gives you a growing set of checks tied to concrete failures. You can use it to see whether edits to prompts, tools, or context handling bring back a problem you already fixed.

## Match the evaluation to the requirement

More than one sequence of tool calls can solve the same task. Write assertions about the properties you need so the agent can still take a reasonable path through the problem.

Use deterministic checks for conditions you can assert directly, such as whether the required validator ran, API arguments contained the required fields, or a request to write outside the allowed scope was rejected. Apply permission checks before execution. The evaluation verifies that those controls worked.

Use qualitative judgment for questions such as whether an investigation was reasonable, whether the answer was clear, or whether several solutions were suitable. A model can help with that judgment, but its ratings can be wrong. Compare its decisions with human judgments and calibrate the criteria where it disagrees.

## Operate the harness like production software

Model updates, prompt changes, and adjustments to tools, permissions, and context all have the potential to change agent behavior. Keep checking those changes in CI, and add a targeted regression when a new failure is understood.

A useful way to think about reliability is **agent quality ≈ model × harness × evaluation × operations**. This is a conceptual model: weakness in one component can undermine the system. A capable model needs appropriate permissions, context, and validation; the resulting system needs evaluations that can detect when its behavior drifts.

The next article looks at debugging multi-turn agent runs by identifying where a failure first occurred. [Read the follow-up: From Scoring to Debugging AI Agents](/en/2026/09/22/agent-evaluation-debugging/).

## Reference

- [Google Developers Blog: The Anatomy of Harness Engineering](https://developers.googleblog.com/the-anatomy-of-harness-engineering-how-to-evaluate-iterate-and-guard-ai-coding-agents/)
