# Question: `<one decision, in plain language>`

A question card carries one open question from the assistant that is stuck to its owner, the assistant that started it. Each owning assistant publishes the question card it accepts ([work reaches a Skill only as a card](../patterns/02-skill-card.md)). The asker fills it; the owner answers under its own authority, or adds what it knows and passes the card one owner further up. The answer comes back down the same chain to the asker, which resumes its held step. See [a question climbs the owner chain](../patterns/20-question-climbs-the-owner-chain.md).

- **Callback on by default.** The return is a [callback](callback-ticket.md), on unless the asker states a reason to turn it off, because the asker needs the answer to continue.
- **Four outcomes.** `answered`; `passed up` (the owner names the owner it waits on and the wake event); `escalated to a person`; `returned unexecuted` when a required field is missing or "Where the asker looked" is empty, naming the missing fields.
- **One identity.** The Question ID, the original request and the correlation stay unchanged on every hop. Each hop is a row in the chain, and the chain is the return route.
- **One question, one card.** When the same question (same dedup key) reaches one owner from several askers, the owner links them to its open card. The answer, and any replacing answer, goes to every linked asker; each hop down records whether it adopted the answer or decided on its own basis.
- **Append-only.** Additions are attributed and never rewrite earlier rows.
- **The asker keeps working.** It names where it looked and continues independent work; a held step names its wake event.
- **A fact question** may carry no options and `Recommended: none` with its reason.
- **Levels.** `red`: the work cannot move without a person's decision; used for every irreversible or authority-gated question. `yellow`: work continues on the recommended option or stub and a person's answer is very useful; allowed only when that option or stub is reversible, otherwise red. A person's later answer travels down as a replacing answer, applied through How to undo, without a second resume. `green`: settled by an owning assistant below the person.
- An answer always carries who decided, the level, the basis and how to undo it.

---

**Asked by:** `<asker>` · **Owner asked:** `<owning assistant>` · **Question ID:** `<stable ID, unchanged on every hop>` · **Asker's open request:** `<upstream request ID>` · **Original request:** `<link>` · **Correlation:** `<original request ID, unchanged on every hop>` · **Dedup key:** `<normalized question + item + area>`

## Question
`<The one decision or fact needed.>` Kind: `decision | preference | fact | access` · Area: `<area the question belongs to>`.

## What it holds
- Blocked step: `<step>` · Checkpoint: `<where the asker resumes>` · Wake event: `<answer arrives>`
- Continues meanwhile: `<independent work the asker keeps doing>`

## Where the asker looked
| Source | State | Finding |
|---|---|---|
| `<source>` | `read / absent / inaccessible / unread` | `<what it showed>` |

## Options and recommendation
| Option | Consequence |
|---|---|
| `<A>` | `<…>` |

Recommended: `<A>` because `<reason>` (or `none` with the reason, for a fact question with no options) · Possible hybrid: `<…>` · Stub if unanswered: `<…>`

## Chain (return route)
| Hop ID | Owner | Received | Kind |
|---|---|---|---|
| `<hop ID>` | `<asker's owner>` | `<time>` | up |

## Additions by level (append-only)
| By | When | Added context and sources | Recommendation | Waiting on · wake event |
|---|---|---|---|---|

## Outcome
`answered | passed up | escalated to a person | returned unexecuted (missing: <fields>)`

## Answer
Decided by: `<owner>` · Level: `green | yellow | red` · Basis: `<sources and rule>` · Reversible: `<yes/no>` · How to undo: `<…>`
Linked askers (same dedup key): `<asker, …>` · Replaces earlier answer: `<none | answer replaced (yellow)>`

| Hop ID | By | Adopted or decided on own basis | Note |
|---|---|---|---|

## Callback
On by default; off only with a stated reason. Return to: `<asker>` along the chain above · On arrival run: `<continuation>`

## Human escalation (only when used)
`<where the person was asked and how it is marked>`

When the card reaches a person, the question takes the short form of [ask only what the human holds](../patterns/19-ask-only-what-the-human-holds.md).
