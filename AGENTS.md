# ConceptTree (CodeMonkey)

Monorepo: `ConceptTree/backend` (FastAPI + psycopg2 + `concepttree` CLI) and `ConceptTree/frontend` (React 18 + Vite). Enforced rules live in `bits.toml`, backend `tests/unit/test_*contract*.py` / `test_docs_sync.py`, and frontend `.eslintrc.json`.

## Verify before finishing
- Root: `bits style check --diff --commit origin/main --config bits.toml --format compact`
- Backend (`ConceptTree/backend`): `venv/bin/black . && venv/bin/flake8 && venv/bin/python -m pytest -q`
- Frontend (`ConceptTree/frontend`): `npm run lint && npm run test:unit && npm run build`
- Wiki (if tracked backend symbols change): `ConceptTree/backend/venv/bin/wiki-sync check` (use `wiki-sync sync` to re-anchor).
