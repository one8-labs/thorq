---
name: readable-code
description: Write code that reads like well-edited prose — self-explanatory names, small focused functions, obvious control flow, and close to zero comments because the code doesn't need them. Use this skill whenever writing, generating, refactoring, or reviewing code in any language (Python, TypeScript, JavaScript, Go, Java, Rust, shell, SQL, etc.), including small snippets, scripts, components, and full modules — even when the user doesn't mention readability, clean code, or comments.
---

# Readable Code

The goal is code a competent engineer can read top to bottom once and understand, without scrolling back, without decoding, and without leaning on comments. Comments are a sign the code failed to explain itself. Fix the code instead, and only comment what no code could ever say.

Code is read far more often than it is written, and AI-generated code is especially prone to a recognizable smell: a comment above every line, docstrings that restate the signature, defensive branches for impossible cases, and generic names like `data`, `result`, `handle`, `process`. Avoid all of that.

## The order of operations

When writing any piece of code, reach for these in order. Only move to the next when the previous can't do the job.

1. **A better name.** Most comments exist because a variable or function is badly named.
2. **A better shape.** Extract a function, introduce an explaining variable, flatten nesting, reorder steps so the story reads forward.
3. **A type.** Types, enums, and named constants document intent that the compiler also enforces.
4. **A comment.** A last resort, governed by the strict test in the Comments section below. Usually you never reach this step.

## Naming

Names carry most of the readability. Spend effort here.

- Name things for what they mean in the domain, not their data type: `pendingInvoices`, not `invoiceList` or `arr`.
- Functions are verbs that say what they return or do: `findOverdueInvoices`, `sendReminderEmail`. A reader should be able to predict the body from the name.
- Booleans read as yes/no questions: `isExpired`, `hasRetriesLeft`, `shouldNotify`.
- Include units when a number has one: `timeoutSeconds`, `distanceKm`, `priceCents`.
- Length tracks scope. A loop index can be `i`; a module-level value needs a full name.
- Banned without a qualifier: `data`, `info`, `item`, `obj`, `result`, `value`, `temp`, `handle`, `process`, `manager`, `helper`, `util`. Say *which* data, *what* processing.
- Follow the language's conventions (snake_case in Python, camelCase in JS/TS, etc.) and the existing codebase's style over personal preference.
- Indent with 4 spaces in every language, including JavaScript, TypeScript, and JSX, where 2 is the common default. Never use tabs. A repo's own formatter config (Prettier, ESLint, `.editorconfig`) takes precedence.

## Shape

- **One function, one job, one level of abstraction.** A function either orchestrates (calls other well-named functions) or does detailed work — not both. The top-level function should read like a summary.
- **Guard clauses over nesting.** Handle the edge cases and return early, so the main path runs flat at the left margin.
- **Explaining variables over clever expressions.** Pull a complex condition into `const isEligibleForRefund = ...` and branch on that.
- **Name magic values.** `MAX_UPLOAD_BYTES = 10 * 1024 * 1024`, not a bare `10485760`.
- **Read top-down.** Put the public/high-level function first and helpers below it, in the order they're called, so the file reads like a story.
- **Keep related things together** and unrelated things apart. A blank line between logical steps is often clearer than a comment heading them.
- **Prefer plain constructs.** A clear `for` loop beats a dense chain of reduces; a lookup table beats a long `if/elif` ladder. Clarity over cleverness, always.
- **Don't over-engineer.** No abstractions, interfaces, config flags, or layers for needs that don't exist yet. Three similar lines are fine; extract on the third real repetition, not the first imagined one.
- **Don't guard the impossible.** Validate at boundaries (user input, network, files), then trust your own types internally. Defensive checks everywhere bury the real logic.

## Comments

The target is zero. Most functions, most files, and most whole features should ship with no comments at all. A comment is a last resort, not a courtesy to the reader.

### The test

Before writing any comment, picture a competent engineer who knows the language and the domain, reading this function cold with only the code in front of them: the names, the types, and the functions it calls. Ask two questions:

1. Would they understand what it does and why?
2. Would they leave it alone, rather than "fix" something that looks wrong?

If both answers are yes, don't write the comment. A comment is allowed only when an answer is no **and** nothing in the code can change that.

### Exhaust the code first

Run every comment you're tempted to write through this ladder. One of the rungs almost always removes the need for it:

1. **Rename** the variable or function so it says what the comment would have said.
2. **Extract a function whose name is the comment.** `# skip weekends` becomes `if is_weekend(day): continue`.
3. **Make a named constant carry the reason.** `CARRIER_MAX_WEIGHT_DECIMALS = 1` instead of `round(w, 1)  # carrier limit`.
4. **Encode it in a type, enum, or assertion,** or pin it with a test whose name states the rule.
5. **Write a precise error message.** It documents the failure case exactly when someone needs it.

### What may survive

Only information that lives outside the code, where the reader cannot recover it by reading:

- **An external fact invisible in the source.** Examples: a third-party API's undocumented behavior, a regulation or contract term, a hardware or platform limit, or the name and source of a non-obvious formula.
- **Deliberate code that looks like a mistake,** where a reasonable engineer cleaning it up would introduce a bug. Examples: a required ordering, an intentional catch-and-ignore, a lint suppression, or a counterintuitive constant.
- **A link** to the issue or upstream bug that a workaround exists for.

### Form

- One line, two at most. If it needs a paragraph, the code needs restructuring, or the explanation belongs in the PR description or a design doc.
- State the reason plainly, directly above the line it concerns. No `NOTE:`, `IMPORTANT:`, or `!!!`.

### Never write

- Comments restating the code (`# increment counter`, `// loop through users`).
- Comments explaining language features or standard library behavior.
- Section banners, step narration (`# Step 1: fetch data`), region markers, or closing-brace comments (`} // end if`).
- File header comments that describe what the file contains.
- Docstrings or JSDoc on functions whose name and types already say it, or `@param` / `:param` lines that restate the types.
- Commented-out code, changelog notes (`# fixed bug`, `# changed by X`), or TODOs.
- Comments addressed to the user in the chat ("Here we handle the edge case you mentioned"). Explanations belong in your reply, not in the code.

### Machine-read docstrings are not comments

Some docstrings are runtime data: LangChain/LangGraph tool docstrings (the model reads them), CLI help text, FastAPI/OpenAPI descriptions, and the documented public API of a published library. Write these, and keep them short and factual. Nothing else gets a docstring.

### Existing code

When your change makes a comment stale, update or delete it. A wrong comment is worse than none. Leave other people's comments elsewhere in the file alone unless asked to clean them up.

### Calibration

In a typical change of a couple hundred lines, expect zero comments, occasionally one or two. If you've written more than that, at least one can be replaced by code. Go back up the ladder.

## Error handling

- Let errors surface with context rather than swallowing them. Catch only what you can actually handle.
- Make error messages specific: what failed, with which input — `f"Invoice {invoice_id} has no customer"`, not `"Invalid data"`.
- Don't wrap every call in try/except. One handler at the right boundary beats ten scattered ones.

## Before returning code

Reread it once as a stranger would and check:

- Could someone understand each function from its name alone?
- Mentally delete every comment and reread the code. Restore a comment only if, without it, a reader would be confused or would "fix" deliberate code into a bug, and no rename, extraction, or constant can prevent that.
- Is any nesting deeper than two levels? Flatten it.
- Is there any generic name (`data`, `result`, `handle`)? Rename it.
- Is there code for a case that can't happen, or a feature nobody asked for? Delete it.

Then keep the chat reply short: the code should speak for itself, so explain only decisions the user would want to know about.

## Language-specific guidance

Before writing code, read the reference file for the language or framework you're working in. These files add idioms, conventions, and before/after examples on top of the general rules above. When a task spans several (a React frontend calling a Node API), read each one that applies.

- **Python** (scripts, FastAPI/Flask/Django, LangChain/LangGraph, data work) → `references/python.md`
- **React** (JSX/TSX components, hooks, Next.js pages, React Native) → `references/react.md`
- **Node.js** (server-side JS/TS: Express, Fastify, Nest, Lambda handlers, workers, CLIs) → `references/nodejs.md`
- **C++** (libraries, services, CLIs, embedded, game/engine code) → `references/cpp.md`. For ownership, concurrency, and build-level decisions, also read the sibling `cpp-expert` skill.

For any other language, apply the general rules above along with that language's own conventions and the existing codebase's style.

`references/examples.md` has general before/after pairs. Read it when you're unsure how far to push a refactor, or whether a comment passes the test.