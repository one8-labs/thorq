---
name: ste100-docs
description: Use when writing or editing any documentation in this repo — Markdown files, Astro Starlight pages, setup/usage guides, tech-design and HLD docs, READMEs, API references, or warnings and notes — so the prose follows ASD-STE100 Simplified Technical English. Covers the controlled-language rules plus this repo's Starlight conventions, and forbids meta-banners that announce the doc is written in STE100.
---

# Writing Docs in Simplified Technical English (ASD-STE100)

All documentation in this repo is written in ASD-STE100 Simplified Technical English: approved vocabulary, one word per meaning, short sentences, active voice, and clearly labeled warnings. Apply these rules to every doc you write or edit here.

## The non-negotiable rule: never announce STE100

**Never add a banner, note, aside, or sentence that tells the reader the document is written in Simplified Technical English.** Do not write any of these, in any form, anywhere in a doc:

- "This page is written in Simplified Technical English (ASD-STE100)."
- "This document uses short sentences, active voice, and one instruction per step."
- A `:::note[Simplified Technical English]` aside, a frontmatter flag, or a footer saying the same thing.

The style is understood. A reader does not need to be told the prose is plain — plain prose shows itself. Announcing it adds a line that carries no information the reader can act on, and it dates the doc to a tooling choice instead of its content. A doc opens straight into its first heading or its first sentence of real content.

If you are editing a doc that already has such a banner, delete it.

### Why agents add it anyway, and why each reason is wrong

| Rationalization | Reality |
|---|---|
| "The reader should know the doc follows a standard." | The reader wants the information, not a note about the writing method. The method is invisible infrastructure. |
| "Other docs in the set have the banner, so this one should match." | They should all have it removed. Consistency toward a defect is still a defect. |
| "It sets expectations for the terse style." | Terse prose sets its own expectation in the first sentence. A label is redundant. |
| "A `:::note` aside looks tidy and official." | Tidy formatting of a useless line is still a useless line. |
| "It's just one line." | One line on every doc is a tax on every reader, forever. Delete it once, here. |

**Red flag:** if you are about to write the words "Simplified Technical English", "ASD-STE100", "short sentences", or "active voice" *inside a doc's body or frontmatter* as a description of that doc, stop. That belongs in this skill, not in the doc.

## The core STE100 rules

Write every sentence by these rules. For the full ~900-word approved dictionary and the complete rule set, read the `simplified-technical-english` skill; the rules below are the working subset for docs in this repo.

- **One word, one meaning.** Pick the one approved word for a meaning and use it every time. Do not reach for a synonym.
- **Short sentences.** A procedure sentence has 20 words or fewer. A descriptive sentence has 25 words or fewer. Split anything longer.
- **One idea per sentence.** Split at "and then", "following which", or a semicolon. Do not use semicolons.
- **Active voice.** Name the actor. Write "The worker claims the job", not "The job is claimed".
- **Direct commands in steps.** Write each procedure step as one command, in the order the reader does it. One action per step.
- **Simple verb forms only.** Use the infinitive, the imperative, simple present, simple past, and simple future. Do not use perfect or continuous tenses.
- **Short noun clusters.** Use three nouns in a row at most. Break a longer stack with a preposition or a relative clause.
- **Articles stay.** Do not drop "the", "a", or "that" to save space.

### Common word substitutions

| Do not use | Use instead |
|---|---|
| ensure, verify, confirm (a condition) | make sure |
| begin, commence, initiate | start |
| prior to | before |
| subsequent to, following (as a preposition) | after |
| perform, carry out, execute (a task) | do |
| utilize | use |
| obtain | get |
| terminate | end, stop |
| in the event that, in case | if |
| approximately | about |
| additional | more, extra |
| sufficient | enough |
| is able to | can |

Keep "check" for a real inspection or test ("check the fitting for leaks"). Keep "make sure" for confirming a condition is true ("make sure the valve is closed"). The two are not interchangeable.

## Warnings, cautions, and notes

State safety and risk information in a labeled block, not inside a plain sentence. Put the block immediately before the step it protects. State the hazard, the consequence, and how to avoid it.

- **WARNING** — a hazard to people.
- **CAUTION** — a hazard to equipment, data, or the task.
- **NOTE** — extra information that is not about safety.

## Starlight conventions for this repo

The docs site is Astro Starlight in `docs/`. Follow these repo-specific conventions on top of the STE100 rules:

- **Put the page title in frontmatter, not an H1.** Starlight renders the `title:` field as the page heading. Do not add a `# Title` line in the body — it creates a duplicate heading.
- **Write a `description:` in frontmatter.** One sentence. It is the page's search and social summary.
- **Render WARNING / CAUTION / NOTE as Starlight asides**, because they are the native block for this:
  - NOTE → `:::note`
  - CAUTION → `:::caution`
  - WARNING → `:::danger`
- **Do not** use a `:::note` aside, or any other block, to announce the STE100 style — see the non-negotiable rule above.
- **Fence every command and code sample** with a language tag (` ```bash `, ` ```sql `, ` ```ts `).
- **After you add or move a page, add it to the sidebar** in `docs/astro.config.mjs`, then run `npm run build` in `docs/` to confirm the page compiles and its internal links resolve.

## What a doc opens with

A doc's first content is a heading or a sentence that does real work. Compare:

```md
---
title: Using ThorQ
description: A step-by-step guide to create queues and jobs.
---

This guide tells you how to create a queue, add a job, and check its status.

## Before You Start
...
```

Not:

```md
---
title: Using ThorQ
---

:::note[Simplified Technical English]
This page is written in Simplified Technical English (ASD-STE100). It uses
short sentences, active voice, and one instruction per step.
:::

This guide tells you how to create a queue...
```

The first version starts with information the reader needs. The second spends its first block telling the reader about the writing style, which the prose already demonstrates.

## Quick reference

| Situation | Do this |
|---|---|
| Starting a new doc | Open with the frontmatter title + a working first sentence. No style banner. |
| Tempted to note the STE100 style | Do not. Delete the thought. The style is understood. |
| A long sentence with "and then" | Split it into two sentences, one idea each. |
| A hazard or risk | Pull it into a WARNING / CAUTION / NOTE block before the step. |
| A fancy verb (utilize, ensure, perform) | Replace with the plain approved word (use, make sure, do). |
| A 4-noun stack | Break it with a preposition or a relative clause. |
| Finished a Starlight page | Add it to the sidebar, then `npm run build` in `docs/`. |

## Common mistakes

- Adding a "This document uses Simplified Technical English" banner. The first and most common defect. Never do it.
- Keeping an H1 in the body of a Starlight page that already has a frontmatter title.
- Using "ensure", "verify", or "perform" out of habit. Use "make sure" and "do".
- Writing a hazard as a plain sentence instead of a labeled block.
- Letting a sentence run past 20 words because it reads fine. It still splits into clearer steps.
