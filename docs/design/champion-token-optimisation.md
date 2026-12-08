# Champion token optimisation

Two opt-in context-policy fields reduce what a long-idle Champion costs when mail wakes it. Both
apply only to bees tagged `apiary:role=champion`. Any other bee, including workers and regular
sessions, ignores them, whatever scope sets them. With neither field set, wake and delivery behave
exactly as before. Daemons with this feature advertise `context.policy.token_optimisation.v1`.

## Fields

`coldWakeHandoff: { minIdleMs, minContextTokens }` (`minIdleMs` 60000–86400000; `minContextTokens`
10000–1000000). The check runs when a `send_wake` would revive a stopped Champion. If the Champion
has been idle at least `minIdleMs` and its last recorded context is at least `minContextTokens`, the
daemon admits a durable handoff (key `cold-wake:<bee>:g<generation>`) instead of reviving the old
provider session. The new session starts from an extractive seed. The seed holds the Champion's
`MEMORY.md`, the newest segment's latest compaction summary and the recent transcript tail, then
the queued mail in order. Any mail can trigger this, including a human message. The daemon never
admits it while another handoff is in flight or a handoff seed is still undelivered.

`asleepMailBatchMs` (5000–600000). Routine mail to a stopped Champion holds its wake until the
oldest pending message is `asleepMailBatchMs` old. The window is fixed and does not slide. The
command records `{ reason: "asleep_mail_batch", batchDueAt }`. Mail that wakes the Champion at
once, and expedites a held wake, is:

- `urgency: "now"`
- authenticated human chat, phone input, or a real human sender (`senderKind: "human"`,
  `operator`, `human:*` other than `human:pollinate`)
- system seeds, handoff seeds, mail-batching control, non-ordinary automation classes, and
  question answers

Automation (`senderKind: "automation"`, `hive*`, `human:pollinate`, task supply) and peer mail
are batched. The daemon does not batch when the wake would cross the provider prompt-cache
expiry (idle 55–60 minutes). Clearing the field, by policy set or at daemon boot, releases held
wakes at once.

I1 telemetry measures a batched message from the fixed `batchDueAt`, never from the command's
mutable retry time. Wake-failure backoff therefore still surfaces as a violation.

## Config storage

`contextPolicy.set` validates strictly. Unknown fields are refused. The daemon writes the
classic fields (`window`, `autoCompactWindow`, `autoCompactPercent`) under `contextPolicy`. The
two fields above go in a sibling `contextPolicyLabs` block with the same
`default`/`roles`/`workspaces` shape:

```json
{
  "contextPolicy": { "roles": { "champion": { "autoCompactWindow": 300000 } } },
  "contextPolicyLabs": { "roles": { "champion": { "asleepMailBatchMs": 120000 } } }
}
```

Runtimes that predate this feature reject unknown keys inside `contextPolicy`, but they ignore
`contextPolicyLabs`. A rollback therefore still boots. On load, this build logs and skips
unknown policy keys in either block (`config.context_policy.ignored`), so a future field cannot
fail boot. Invalid values for known fields still fail config load.

A Champion role policy that sets only Labs fields keeps the built-in Champion auto-compact
threshold.
