# Static bundle conformance fixture

A copy of `tests/view/static_conformance/fixture/` from inspect_scout. Each
directory is one live engine: `eval-logs/` (SQLite: the eval-log transcript
index and the scan store) and `parquet/` (DuckDB: a parquet transcript
database). Each holds a bundle's `api/` catalogs, the requests
(`cases.json.zst`) and live `scout view`'s answers (`expected.json.zst`).
`../../conformance.test.ts` runs every case against the static API.

To regenerate, in an inspect_scout checkout:

```
.venv/bin/python -m tests.view.static_conformance.generate
```

then replace this directory's engine folders with the new `fixture/`
contents. Cases that differ for a known reason are listed in the test, not
here, so regenerating keeps them.
