---
title: PostgreSQL Commands
description: A reference of common PostgreSQL commands for setting up and inspecting the ThorQ database.
---

A reference of common PostgreSQL commands for setting up and inspecting the ThorQ database.

## Commands used

```bash
sudo -i -u postgres
```

```sql
SELECT * FROM pg_catalog.pg_user;
```

```bash
createuser -s postgres
psql -U postgres
```

```sql
ALTER USER postgres WITH PASSWORD 'your_secure_password';
```

```bash
psql -d DATABASE_NAME -U USERNAME
```

Inside `psql`:

- `\d` — describe the complete table list.
- `\d TABLE_NAME` — describe a table.
- `\c DATABASE_NAME` — connect to a database.
- `\! clear` — clear the screen.

Create an application user with access to the database:

```sql
CREATE USER app_user WITH PASSWORD 'secure_password';
GRANT ALL PRIVILEGES ON DATABASE your_database TO app_user;
```

## PostgreSQL commands on macOS

```bash
psql postgres
```

```sql
CREATE ROLE postgres WITH LOGIN PASSWORD 'postgres';
ALTER ROLE postgres WITH SUPERUSER;
```
