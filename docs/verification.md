# Reproducing the acceptance suite

Use a disposable checkout, the locked environments from the README and an empty, isolated PostgreSQL cluster. The tests create synthetic identities and evidence. Never point these commands at shared data. Stop any existing local servers on ports 3000 and 8000.

```sh
uv lock --check
uv run ruff check services tests
uv run mypy services tests
uv run pytest -q --cov=gateway --cov-report=term-missing --cov-report=xml:coverage.xml --cov-fail-under=80 --junitxml=gateway.xml
npm run lint && npm run typecheck && npm run build
PLAYWRIGHT_JUNIT_OUTPUT_NAME=browser.xml npx playwright test --reporter=list,junit
(cd services/projection && go vet ./... && go test -cover -count=1 ./... && go build -o /tmp/sentinel-projection .)
ml/.venv/bin/python -m pytest -q ml
```

For the physical outage test only, export TEST_PG_CTL with the absolute path to pg_ctl and PGDATA with the disposable cluster directory. It actually stops and restarts that cluster. Without these variables the browser suite skips this test. CI exercises a separate Compose outage and retains gateway and browser JUnit results, gateway XML coverage and synthetic screenshots for seven days when available.

## Interpreting results

- Each report and write contract creates an independent session and organization. A wrong CSRF token must fail before an authorized write. The role matrix tests ten report templates, including PDF parsing. The case replay test extracts the case identifier from the graph and checks the same identifier in the downloaded PDF.
- Scenario tests compare emitted records and exact triggered rules against independent expectations. Fixed clocks test both sides of Pune's shift boundaries. Real session, database and latency checks still use elapsed wall time.
- Count parameterized cases individually. Browser assertions include keyboard checks and selected axe rules. These checks do not establish full accessibility compliance. The coverage gate measures Python gateway lines only. The Go tool measures statements. Browser source coverage and SQL coverage are unmeasured. No combined percentage is inferred.
- To measure offline training separately install coverage in the isolated ML environment, run `ml/.venv/bin/python -m coverage run --source=ml -m pytest -q ml` then `ml/.venv/bin/python -m coverage report --omit=ml/test_train.py`. The test retrains five models on synthetic records.
