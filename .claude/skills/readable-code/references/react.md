# React

Read this whenever the code is React (JSX/TSX), including Next.js and React Native components. It adds React-specific habits on top of the general rules in SKILL.md. Assumes function components and hooks. Use TypeScript unless the project is plain JS.

## Contents
1. Components
2. Props
3. State
4. Effects
5. Custom hooks
6. JSX readability
7. Data fetching
8. Events and naming
9. File layout
10. Before / after

## 1. Components

- One component, one job. If you need "and" to describe it, split it.
- A component's name is a noun for what it renders: `InvoiceTable`, `PullRequestCard`. Avoid generic names like `Wrapper`, `Container`, or `Component2`.
- Keep the render body scannable. When a component passes ~100 lines, or the JSX nests more than a few levels, extract child components with meaningful names.
- Extract a child component for a meaningful chunk of UI, not for every `<div>`. Over-splitting is as hard to read as one giant component.
- Use named function declarations (`function OrderSummary(...)`) so components show up clearly in stack traces and DevTools.

## 2. Props

- Type props with an explicit `type` or `interface` named `<Component>Props`, and destructure them in the signature.
- Boolean props read as adjectives or questions: `isLoading`, `disabled`, `showAvatar`.
- Prefer one meaningful prop over many configuration flags. Several booleans that combine (`isCompact`, `isMinimal`, `isTiny`) usually want a single `variant: "compact" | "minimal"`.
- Pass `children` or a render slot instead of long chains of `renderX` props when you can.
- Avoid prop drilling through more than two layers that don't use the prop. Use composition first, and context second.

## 3. State

- Keep the minimum state. Anything computable from props or other state is a derived value, computed in render:

```tsx
const visibleRows = rows.filter((row) => row.status === filter);
```

  Don't mirror it into `useState` and sync it with an effect.
- Use one `useState` per independent piece of state. Use `useReducer` when several values change together or transitions have names (`"submitted"`, `"failed"`).
- Model mutually exclusive states as one union, not several booleans:

```tsx
type SyncState =
    | { status: "idle" }
    | { status: "syncing" }
    | { status: "failed"; error: string };
```

- Name setters `setX` to match `x`. Use the updater form `setCount((c) => c + 1)` when the next value depends on the previous one.
- Don't reach for `useMemo` / `useCallback` by default. Add them for measured cost or referential-equality needs, such as memoized children or effect dependencies. They add noise.

## 4. Effects

Effects are for syncing with something outside React: subscriptions, timers, DOM APIs, network. Most bugs and most unreadable components come from effects that shouldn't exist.

- Don't use an effect to compute derived values, to reset state when a prop changes (use a `key` instead), or to respond to a user event (do it in the handler).
- One effect per concern, with a clear dependency list. Never silence the exhaustive-deps lint rule without a written reason.
- Always return a cleanup when you subscribe, start a timer, or start a request you can cancel.
- If an effect needs a comment to explain what it's doing, extract it into a custom hook whose name explains it.
- No comments describing what a component renders or what a prop is for. The component name, the `Props` type, and good prop names say that.

## 5. Custom hooks

- Extract a hook when stateful logic is reused, or when it makes a component's body read as intent: `const { pullRequests, isLoading } = usePullRequests(repo)`.
- Hook names start with `use` and describe what they give you, not how they work.
- Return an object with named fields when there are more than two values. Return a tuple only for `useState`-like pairs.

## 6. JSX readability

- Return early for loading, error, and empty states before the main JSX, the same way you'd use guard clauses:

```tsx
if (isLoading) return <Spinner />;
if (error) return <ErrorBanner message={error.message} />;
if (pullRequests.length === 0) return <EmptyState />;
```

- Avoid nested ternaries in JSX. Use early returns, a small sub-component, or a lookup object instead.
- `cond && <X />` is fine, but guard numbers explicitly. `items.length > 0 && ...` avoids rendering a stray `0`.
- Pull long conditions and computed values into well-named variables above the `return`.
- Lists need stable, meaningful `key`s from the data, such as IDs. Never use the array index for lists that can reorder or change.
- Keep inline handlers to one short expression. Anything longer becomes a named `handleX` function.

## 7. Data fetching

- If the project uses a data library (TanStack Query, SWR, RTK Query, framework loaders), use it rather than `useEffect` + `fetch`.
- Keep API calls in a typed client module (`api/pullRequests.ts`), not inline in components. Components ask for data by intent.
- Handle loading, error, and empty states explicitly. Leaving them unhandled is not "minimal", it's unfinished.

## 8. Events and naming

- Prop names use `onX` (`onApprove`). The handler functions inside the component that implement them use `handleX` (`handleApproveClick`).
- Name handlers for the user's intent (`handleMergeClick`), not the DOM event (`handleClick2`).
- Use controlled inputs for forms with validation. Uncontrolled inputs with `FormData` are fine for simple submits.

## 9. File layout

- **Indent with 4 spaces**, never 2 and never tabs. This applies to JS/TS logic, JSX, object literals, and union types alike. If the repo has a Prettier, ESLint, or `.editorconfig` setting, match it. When setting up a new project, configure Prettier with `"tabWidth": 4, "useTabs": false` so the formatter enforces it.
- One exported component per file, named the same as the file. Small private sub-components used only there can live below it.
- Order within a file: imports, types, the main component, then private sub-components and helpers.
- Colocate a component's hook, styles, and tests with it. Avoid global `utils/` dumping grounds.
- Follow the project's existing styling approach (Tailwind, CSS modules, styled-components). Don't introduce a second one.

## 10. Before / after

Before:

```tsx
export default function Comp({ data, flag }: any) {
    const [items, setItems] = useState([]);
    const [filtered, setFiltered] = useState([]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState(null);

    // fetch data on load
    useEffect(() => {
        setLoading(true);
        fetch("/api/prs?repo=" + data.repo)
            .then((r) => r.json())
            .then((d) => { setItems(d); setLoading(false); })
            .catch((e) => { setErr(e); setLoading(false); });
    }, []);

    // filter items when they change
    useEffect(() => {
        setFiltered(flag ? items.filter((i: any) => i.state === "open") : items);
    }, [items, flag]);

    return (
        <div>
            {loading ? <Spinner /> : err ? <p>Error</p> : filtered.length ? filtered.map((i: any, idx: number) => (
                <div key={idx} onClick={() => { window.open(i.url); track("pr_click", i.id); }}>{i.title}</div>
            )) : <p>Nothing</p>}
        </div>
    );
}
```

After:

```tsx
type PullRequestListProps = {
    repo: string;
    openOnly?: boolean;
};

export function PullRequestList({ repo, openOnly = false }: PullRequestListProps) {
    const { data: pullRequests = [], isLoading, error } = usePullRequests(repo);

    if (isLoading) return <Spinner />;
    if (error) return <ErrorBanner message={`Couldn't load pull requests for ${repo}`} />;

    const visiblePullRequests = openOnly
        ? pullRequests.filter((pr) => pr.state === "open")
        : pullRequests;

    if (visiblePullRequests.length === 0) return <EmptyState message="No pull requests" />;

    return (
        <ul>
            {visiblePullRequests.map((pr) => (
                <PullRequestRow key={pr.id} pullRequest={pr} />
            ))}
        </ul>
    );
}

function PullRequestRow({ pullRequest }: { pullRequest: PullRequest }) {
    function handleOpenClick() {
        track("pr_click", pullRequest.id);
        window.open(pullRequest.url);
    }

    return <li onClick={handleOpenClick}>{pullRequest.title}</li>;
}
```

The second effect disappeared because filtering is a derived value. The first effect became a data hook. The nested ternary became early returns.