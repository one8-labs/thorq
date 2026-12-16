# C++

Read this whenever the code is C++: libraries, services, CLIs, embedded, or game/engine code, on any standard from C++11 up. It adds C++-specific habits on top of the general rules in SKILL.md. For the broader architecture and idiom decisions (ownership model, concurrency, build setup), read the sibling `cpp-expert` skill.

## Contents
1. Naming and files
2. Ownership as documentation
3. Headers and includes
4. Modern idioms over manual control flow
5. Error handling
6. Const-correctness and parameter passing
7. Templates and generic code
8. What C++ comments are actually for
9. Before / after

## 1. Naming and files

- Types (classes, structs, enums, concepts) are `PascalCase`. Functions and variables are `snake_case`, matching the standard library and the C++ Core Guidelines. Follow the existing codebase's convention instead if it differs — consistency within a file beats a personal preference.
- Private member variables get a trailing underscore (`retry_count_`), so a reader never confuses a member with a local or parameter.
- Constants and compile-time values are named for what they bound, not what they are: `kMaxRetryCount`, `max_retry_count`, not `LIMIT` or a bare `3`.
- One class per header/source pair, named after the class: `OrderValidator.h` / `OrderValidator.cpp`, not `utils.h`.
- Use `#pragma once`, not manual include guards — one line instead of three, nothing to typo.

## 2. Ownership as documentation

This is the single biggest readability lever in C++. In most languages a comment explains who owns a value and when it dies; in C++ the type can say it instead, and the compiler checks it.

- Own a resource with a value, a container, or a smart pointer — never a raw `new`/`delete` pair. `std::unique_ptr<T>` says "this scope owns it, exclusively" without a word of prose. `std::shared_ptr<T>` says "ownership is shared" — reach for it only when lifetime genuinely is shared, not as a default.
- A raw pointer or reference parameter means "observes, does not own, must outlive the call." A reader shouldn't need a comment to know that — it falls out of the signature taking `T*`/`T&` instead of `std::unique_ptr<T>`.
- Return by value. Let move semantics and copy elision make it cheap. A function returning `std::vector<Order>` is more honest than one filling an out-parameter, because the return type states what comes back.
- If a lifetime invariant truly can't be expressed in the type system (a non-owning pointer that must outlive some other object, with nothing enforcing it), that's one of the few places a one-line comment earns its keep — see section 8.
- Prefer `std::string_view` / `std::span` for non-owning views over data someone else owns, so "this function doesn't keep this" is visible in the signature.

```cpp
// Before: ownership is a comment, enforced by nothing
Connection* open_connection(const std::string& host);  // caller must call close_connection()
void close_connection(Connection* conn);

// After: ownership is the type, enforced by the compiler
std::unique_ptr<Connection> open_connection(const std::string& host);
```

## 3. Headers and includes

- Include only what a header directly uses; forward-declare the rest (`class Order;`) when you only need a pointer or reference to it. This keeps compile times honest and keeps the reader from guessing which include actually matters.
- Never write `using namespace std;` (or any `using namespace`) in a header — it leaks into every file that includes it.
- Keep a header's public surface to what callers need. Implementation details that don't belong in the interface go in the `.cpp` file, an anonymous namespace, or a `detail::` namespace — not exposed just because it was convenient to declare them there.
- Order includes: the matching header first, then C++ standard library, then third-party, then other project headers — each group alphabetical, blank line between groups. A consistent order makes a missing include jump out.

## 4. Modern idioms over manual control flow

Older C++ patterns often need a comment to explain what they're doing; the modern equivalent says it directly.

- Range-based `for` over index loops, unless you genuinely need the index: `for (const auto& order : orders)`, not `for (int i = 0; i < orders.size(); ++i)`.
- Standard algorithms over hand-rolled loops: `std::ranges::find_if(orders, is_overdue)` instead of a loop with a flag variable. The algorithm name states the intent; a loop makes the reader replay it.
- `auto` when the type is obvious from the right-hand side or would just repeat itself (`auto it = orders.begin()`); spell out the type when it adds information the reader can't otherwise see.
- Structured bindings over `.first`/`.second` or index access: `for (const auto& [id, order] : orders_by_id)`, not `for (const auto& p : orders_by_id)` with `p.first` scattered below.
- `std::optional<T>` for "may not have a value" instead of a sentinel (`-1`, `nullptr`, empty string) plus a comment explaining what the sentinel means.
- `std::variant` or an enum class over a type-tag integer plus a `switch` the reader has to trust is exhaustive.
- Constrain templates with `concept`/`requires` instead of a comment stating the assumed requirements — the compiler then enforces what the comment could only assert.
- `constexpr`/`consteval` for values and functions that are genuinely compile-time, so the reader sees "this happens before runtime" in the declaration, not in a comment.

## 5. Error handling

- Prefer exceptions for genuinely exceptional, rare failures in code that isn't on a hot path; use `std::expected<T, E>` (C++23) or a project's equivalent `Result` type where failure is a normal, expected outcome the caller must handle, such as parsing or I/O.
- Don't use error codes plus an out-parameter when either of the above is available — the caller can ignore an ignored return value silently, which is the opposite of readable.
- RAII handles cleanup on the exception path for free. Don't write a `catch` block whose only job is to release a resource that a destructor could release instead.
- An empty `catch` block that deliberately ignores an error is a case where the code looks like a bug to a future maintainer — name the catch's purpose with a short comment per the general rule, or better, name the surrounding function so the catch is obviously deliberate (`try_delete_cache_best_effort`).
- Mark functions `noexcept` when they truly cannot throw — it documents a guarantee the compiler checks, not just an assertion in prose.

## 6. Const-correctness and parameter passing

- Mark everything `const` that isn't mutated: member functions, parameters, locals. `const` on a method signature tells the reader "this doesn't change the object" without a comment.
- Pass small, trivially-copyable types (`int`, `double`, a small struct) by value. Pass larger read-only types by `const&`. Pass a sink parameter (the function will store or move from it) by value and `std::move` it in.
- Default member initializers and member initializer lists over assignment in a constructor body — the declaration shows the initial state at the point the reader is already looking.

## 7. Templates and generic code

- Name template parameters for what they mean, not just `T`/`U`, once the constraint matters: `template <std::ranges::range Container>`, not `template <typename T>`, when the body genuinely needs range operations.
- Prefer an overload set or `if constexpr` over deep template metaprogramming when either reads just as well — clarity over cleverness applies to templates too.
- A constrained template (via `concept`) documents its own requirements in the signature. An unconstrained template needing a comment like `// T must support operator<` is a sign to add the concept instead.

## 8. What C++ comments are actually for

Apply the general comment test from SKILL.md first. A few things are specific to C++:

- **Don't comment** what `override`, `final`, `explicit`, `= delete`, `= default`, `noexcept`, or `[[nodiscard]]` already say. These keywords exist so the comment doesn't have to.
- **Don't comment** `// smart pointer, caller doesn't own this` — that's what the type is for (section 2).
- **Do comment**: a memory-ordering choice on an atomic (`// release pairs with the acquire in consumer()`), a required field/struct layout for ABI or wire-format compatibility, a workaround for a specific compiler bug (with the bug number), or a genuine lifetime invariant the type system can't express.
- Doxygen-style comments (`/// @brief`, `/// @param`) belong only on the public API of a library other teams or projects consume — never on internal, same-codebase functions whose name and signature already say what they do.

## 9. Before / after

Before:

```cpp
// This class manages a database connection
class ConnMgr {
public:
    // constructor opens the connection
    ConnMgr(std::string h, int p) {
        host = h;
        port = p;
        conn = new Connection(host, port);  // raw pointer, must delete later
    }
    // destructor closes it
    ~ConnMgr() {
        if (conn != nullptr) {
            conn->close();
            delete conn;
        }
    }
    // runs a query and returns results, -1 means error
    int run(std::string q, std::vector<Row>& out) {
        if (conn == nullptr) return -1; // not connected
        auto result = conn->execute(q);
        if (!result.ok) return -1;
        for (int i = 0; i < result.rows.size(); i++) {
            out.push_back(result.rows[i]); // copy each row
        }
        return 0;
    }
    std::string host;
    int port;
    Connection* conn;
};
```

After:

```cpp
class DatabaseConnection {
public:
    DatabaseConnection(std::string host, int port)
        : host_(std::move(host)), port_(port), connection_(std::make_unique<Connection>(host_, port_)) {}

    std::expected<std::vector<Row>, QueryError> run(const std::string& query) {
        auto result = connection_->execute(query);
        if (!result.ok) {
            return std::unexpected(QueryError{query, result.error_message});
        }
        return result.rows;
    }

private:
    std::string host_;
    int port_;
    std::unique_ptr<Connection> connection_;
};
```

`unique_ptr` makes the destructor's job automatic, so there's no manual `delete` or null check to narrate. `std::expected` replaces the `-1`/out-parameter pair, so a caller can't silently ignore failure the way an unchecked return code allows. Every comment was replaced by a name or a type.
