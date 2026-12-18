# KALIrent SQL injection prevention review

18 December 2026 • Backend • Local working tree

**Result.** The seven new regression tests passed. In the selected workflows, the backend sent user values separately from SQL text. The review covered specific query paths. It cannot establish that every endpoint or future change is immune to SQL injection.

## Evidence by workflow

The new tests use synthetic data and capture calls at the database interface. They check the actual SQL and value arrays produced by the application. Where the same operation is repeated with different input, the tests compare the statement text. Ordinary names containing apostrophes exercise punctuation handling.

| Workflow | Verified behavior |
| --- | --- |
| Login | The lookup binds the normalized email at `$1`. The synthetic password stays out of the SQL text. |
| Room search | Property ID, room type, barangay, search text, maximum price, limit and offset are passed as parameters. |
| Room filter validation | Invalid property IDs, page sizes, offsets, availability, price periods and duplicate search values return HTTP 400 before a database call. |
| Booking decline | The two locking queries bind booking and reviewer IDs. The update binds status, notes and the decline reason. |
| Payment review | The owner scope and tenant-facing review note remain separate parameters. |
| Lease edit | The related booking update binds the edited notes at `$5`. |
| Admin security logs | Search terms and filters use parameters. Literal percent and underscore characters are escaped for search matching. |

Room availability and price period select predefined SQL conditions. Admin log tabs and categories are checked against allowed choices. Keep these checks when adding options. PostgreSQL parameters represent data values, so applications must separately control structural choices such as column names and sort direction. See [node-postgres queries](https://node-postgres.com/features/queries) and the [OWASP SQL injection prevention guidance](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html).

## Reproduce the checks

From the backend directory, run the focused tests with the project runtime on Windows.

```powershell
.\node_modules\.bin\node.cmd --test tests/unit/sql-parameters.test.js tests/unit/booking-list.test.js tests/unit/lease-edit.test.js tests/unit/tenant-payments.test.js tests/unit/system-logs.test.js
```

Run `npm test` for the full backend unit suite. Both commands include the seven new checks.

| Run | Result | Local evidence |
| --- | --- | --- |
| Focused, five files | 112 passed | `artifacts/sql-parameter-tests.log` |
| First full suite | 805 passed, 29 tenant invitation tests failed with a local fetch port error | `artifacts/sql-parameter-unit.log` |
| Full suite rerun on fresh ports | 834 passed, zero skipped | `artifacts/sql-parameter-unit-rerun.log` |

The counts overlap. The port error cleared on rerun without code changes. This work added tests and documentation only. It did not change deployed behavior, execute the new test queries against production, or perform a live penetration test.
