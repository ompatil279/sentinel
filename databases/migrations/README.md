
Run `uv run python services/api-gateway/gateway/db.py` from the root with DATABASE_URL configured. Each applied SQL file is recorded by name and checksum. Add new migrations instead of editing recorded files. Use an isolated database for the test suite, which applies outstanding migrations.
