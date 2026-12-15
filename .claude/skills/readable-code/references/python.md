# Python

Read this whenever the code is Python. It adds Python-specific habits on top of the general rules in SKILL.md.

## Contents
1. Naming and layout
2. Types as documentation
3. Data shapes
4. Control flow and idioms
5. Functions and modules
6. Errors
7. Async
8. Docstrings and comments
9. Before / after

## 1. Naming and layout

- `snake_case` for functions and variables, `PascalCase` for classes, `UPPER_SNAKE` for module-level constants.
- A leading underscore marks module-private helpers (`_parse_row`). Don't use it to decorate everything.
- Put the public entry point near the top of the module and private helpers below it, in call order.
- Imports at the top, grouped: standard library, third-party, local. No wildcard imports.
- Follow whatever formatter the project uses (Black, Ruff). Don't hand-align code.

## 2. Types as documentation

Type hints replace most parameter docs. Use them on every function signature.

- Use built-in generics and union syntax (`list[str]`, `dict[str, int]`, `str | None`), unless the project targets an older Python.
- Use `Literal` or `Enum` instead of magic strings: `status: Literal["pending", "shipped", "delivered"]`.
- Use `NewType` or a small dataclass when two values share a type but mean different things (`OrderId` vs `CustomerId`).
- Accept the narrowest abstract type you need (`Iterable`, `Mapping`, `Sequence`), and return concrete types.
- Don't annotate local variables when the right-hand side already makes the type obvious.

## 3. Data shapes

Passing raw dicts around forces readers to guess keys. Give structured data a name.

- `@dataclass(frozen=True)` for plain value objects. Use `slots=True` when there are many instances.
- `TypedDict` when the data really is a dict (JSON payloads, kwargs).
- Pydantic models at external boundaries (API input, config, LLM tool schemas), where you need validation. Inside the app, trust the validated model.
- `NamedTuple` is fine for small immutable records that are unpacked positionally.

```python
@dataclass(frozen=True)
class Shipment:
    id: str
    weight_kg: float
    destination_pincode: str
    is_express: bool = False
```

## 4. Control flow and idioms

- Use a comprehension for one simple map or filter. When it needs a nested loop plus a condition, or doesn't fit on one or two lines, write a loop or extract a predicate function.
- `any()` / `all()` over manual flag loops.
- `enumerate()` and `zip(strict=True)` over index arithmetic.
- `dict.get(key, default)` and `collections.defaultdict` / `Counter` over manual key checks.
- Use `match` for real structural dispatch (shapes of messages, event types). Don't use it as a fancy `if/elif` on one value; a dict lookup is often clearer.
- Use the walrus operator `:=` sparingly. It's fine in `while chunk := f.read(...)`, but avoid it in complex conditions.
- Use `pathlib.Path` over `os.path` string juggling.
- Use f-strings for formatting. Use lazy `%s` formatting only in logging calls.
- Context managers (`with`) for anything that must be closed or released.

## 5. Functions and modules

- Use keyword-only arguments (`*`) when a function takes more than one or two parameters of the same type, or any boolean flag: `def send(message, *, retry: bool = True)`. A call like `send(msg, True, False)` is unreadable.
- Never use mutable default arguments. Use `None` and create the default in the body.
- Return early. Return a value or raise an exception. Don't return `None` to signal failure when the caller can't tell why.
- Prefer module-level functions over classes holding only static methods. Add a class only when there's state or a real interface.
- Avoid `**kwargs` pass-through chains that hide what a function accepts.
- Avoid catch-all `utils.py` files. Put a helper next to the code that uses it.

## 6. Errors

- Raise specific exceptions. Define a small custom one when callers need to tell cases apart: `class CarrierRateLimited(Exception)`.
- Catch the narrowest exception type you can. Never use a bare `except:`. Use `except Exception` only at a top-level boundary (worker loop, request handler), and log it there.
- Chain exceptions with `raise ... from err` so the original cause stays visible.
- Use `logger.exception(...)` inside an except block, not `print`. Get the module logger with `logger = logging.getLogger(__name__)`.

```python
try:
    response = client.get_rates(shipment)
except httpx.HTTPStatusError as err:
    raise CarrierRateError(f"Rate lookup failed for shipment {shipment.id}") from err
```

## 7. Async

- Don't mix blocking I/O into async functions. Use async clients, or wrap blocking calls with `asyncio.to_thread`.
- Use `asyncio.gather` (or `TaskGroup` on 3.11+) for independent concurrent work. A sequential `await` in a loop reads as "these must happen in order", so use it only when they actually must.
- Name coroutines like the sync functions they would otherwise be (`fetch_orders`, not `fetch_orders_async`), unless both versions exist side by side.

## 8. Docstrings and comments

Follow the strict comment test in SKILL.md. Python-specific notes:

- No docstrings by default, including on public functions. Type hints carry the parameters, the return type carries the result, named constants carry the magic values, and `raise` statements in the body show the failure cases.
- Write a docstring only when a machine reads it:
    - LangChain/LangGraph tools, where the docstring is the description the model uses to choose the tool.
    - Click/Typer commands, where it becomes the CLI help.
    - FastAPI route descriptions, where it becomes the OpenAPI docs.
    - The public API of a library published to PyPI.
- Keep machine-read docstrings to one or two plain sentences. Skip `Args:` / `Returns:` blocks that restate the type hints.
- Never use `# type: ignore` or `# noqa` bare. Use the narrowest form (`# type: ignore[arg-type]`) with a short reason, since a suppression is exactly the kind of deliberate-looking-wrong code a reader would "fix".

## 9. Before / after

Before:

```python
def get_data(ids, flag=False):
    # fetch the orders
    res = []
    for i in range(len(ids)):
        try:
            r = requests.get(BASE + "/orders/" + str(ids[i]))
            d = r.json()
            if flag == True:
                if d["status"] == "delivered":
                    res.append(d)
            else:
                res.append(d)
        except:
            pass
    return res
```

After:

```python
def fetch_orders(order_ids: Iterable[str], *, delivered_only: bool = False) -> list[Order]:
    orders = [fetch_order(order_id) for order_id in order_ids]
    if delivered_only:
        return [order for order in orders if order.status == "delivered"]
    return orders


def fetch_order(order_id: str) -> Order:
    response = httpx.get(f"{ORDERS_API_URL}/orders/{order_id}", timeout=10)
    response.raise_for_status()
    return Order.model_validate(response.json())
```

The silent `except: pass` is gone on purpose. A failed fetch now surfaces instead of quietly shrinking the result list.