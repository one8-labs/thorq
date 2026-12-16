# Before / After Examples

## 1. Comments replaced by names and shape (Python)

Before:

```python
def process(data):
    # list to store results
    result = []
    # loop through orders
    for d in data:
        # check if order is not cancelled
        if d["status"] != "cancelled":
            # check if order is older than 30 days
            if (datetime.now() - d["created_at"]).days > 30:
                # check if unpaid
                if not d["paid"]:
                    result.append(d)
    # return the result
    return result
```

After:

```python
OVERDUE_AFTER_DAYS = 30


def find_overdue_orders(orders):
    return [order for order in orders if is_overdue(order)]


def is_overdue(order):
    if order["status"] == "cancelled" or order["paid"]:
        return False
    age = datetime.now() - order["created_at"]
    return age.days > OVERDUE_AFTER_DAYS
```

Every comment disappeared because the names now say it.

## 2. Guard clauses instead of nesting (TypeScript)

Before:

```ts
async function handle(req: Request) {
    if (req.user) {
        if (req.user.role === "admin") {
            const body = await req.json();
            if (body.reportId) {
                return generateReport(body.reportId);
            } else {
                return error(400, "missing reportId");
            }
        } else {
            return error(403, "forbidden");
        }
    } else {
        return error(401, "unauthorized");
    }
}
```

After:

```ts
async function handleReportRequest(req: Request) {
    if (!req.user) return error(401, "Not signed in");
    if (req.user.role !== "admin") return error(403, "Only admins can generate reports");

    const { reportId } = await req.json();
    if (!reportId) return error(400, "Request body must include reportId");

    return generateReport(reportId);
}
```

## 3. Orchestrator reads like a summary (Python)

```python
def sync_shipments_to_warehouse(date):
    shipments = fetch_shipments_created_on(date)
    pending = [s for s in shipments if not s.synced]
    payload = build_warehouse_payload(pending)
    upload_to_warehouse(payload)
    mark_as_synced(pending)
```

No "Step 1 / Step 2" comments needed; each line is a step.

## 4. Every candidate comment, put through the test

Here is a function as it might first be written, with each comment numbered:

```python
def prepare_label(parcel):
    # 1. convert grams to kg
    weight = parcel.weight / 1000
    # 2. carrier only accepts one decimal place
    weight = round(weight, 1)
    # 3. Delhivery's label API returns 500 for pincodes with a leading zero
    #    unless sent as a string, despite their schema saying integer.
    pincode = str(parcel.pincode)
    # 4. build and return the label request
    return LabelRequest(weight_kg=weight, pincode=pincode)
```

1. Restates the code. Removed by the rename `weight_kg = parcel.weight_grams / 1000`.
2. Is a reason, but a constant can carry it. Removed by `CARRIER_MAX_WEIGHT_DECIMALS = 1`.
3. Survives. It's an external fact that no name can hold, and without it someone would "fix" the `str()` back to an int. It gets cut to one line.
4. Step narration. Removed.

```python
CARRIER_MAX_WEIGHT_DECIMALS = 1


def prepare_label(parcel):
    weight_kg = round(parcel.weight_grams / 1000, CARRIER_MAX_WEIGHT_DECIMALS)
    # Delhivery 500s on leading-zero pincodes sent as integers, despite its schema.
    return LabelRequest(weight_kg=weight_kg, pincode=str(parcel.pincode))
```

Four comments in, one comment out. That ratio is typical.

The same applies to ordering constraints. Try the name first:

```ts
await invalidateCacheBeforeWrite(userKey);
await db.users.update(user);
```

If the ordering still isn't obvious from the code, a one-line comment is justified, because a reasonable cleanup could reorder these lines and introduce a bug.

## 5. Explaining variable over clever expression (TypeScript)

Before:

```ts
if (user.plan !== "free" && (Date.now() - user.lastPaymentAt) / 864e5 < 35 && !user.flags.includes("chargeback")) {
    enablePremiumFeatures(user);
}
```

After:

```ts
const PAYMENT_GRACE_DAYS = 35;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const daysSincePayment = (Date.now() - user.lastPaymentAt) / MS_PER_DAY;
const isPaidAndCurrent = user.plan !== "free" && daysSincePayment < PAYMENT_GRACE_DAYS;
const hasChargeback = user.flags.includes("chargeback");

if (isPaidAndCurrent && !hasChargeback) {
    enablePremiumFeatures(user);
}
```

## 6. Docstrings: almost never

Skip it. The name, types, and return type say everything:

```python
def get_user_by_email(email: str) -> User | None:
    ...
```

Skip it here too. Move the "docs" into code:

```python
RESERVATION_HOLD_MINUTES = 15


def reserve_inventory(sku: str, quantity: int) -> Reservation:
    available = stock_level(sku)
    if available < quantity:
        raise OutOfStockError(f"{sku}: requested {quantity}, only {available} available")
    expires_at = now() + timedelta(minutes=RESERVATION_HOLD_MINUTES)
    return Reservation(sku=sku, quantity=quantity, expires_at=expires_at)
```

The hold time is a named constant, the expiry is a field on the return type, and the error is visible in the body. A docstring would only repeat them.

Write it when a machine reads it. A LangChain tool docstring is the description the model uses to decide when to call the tool:

```python
@tool
def track_shipment(awb_number: str) -> str:
    """Get the live status and last scan location of a shipment by its AWB number.
    Use when the user asks where a parcel is or when it will arrive."""
```