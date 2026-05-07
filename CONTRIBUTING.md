# Contributing

Thanks for considering a contribution. This is a solo project at the moment, but issues, PRs, and feedback are welcome.

## Quick development setup

```bash
git clone https://github.com/dwiahmaddzul/autoannotate.git
cd autoannotate
python -m venv venv
source venv/bin/activate    # Windows: venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app:app --reload
```

The server reloads on Python file changes. Frontend is vanilla HTML/CSS/JS with ES Modules — refresh the browser to pick up changes.

## Codebase orientation

- `app.py` — FastAPI routes, request handling, the `ModelManager` singleton.
- `analytics_engine/` — pure-Python analytics modules (no I/O, take a `DatasetCtx`, return dicts). Each module is independently testable.
- `templates/` — Jinja-less HTML files served as plain text. Keep them as a thin shell of markup; logic belongs in `static/js/`.
- `static/js/analytics/` — ES Module frontend for the analytics page. Editor and dashboard frontends still inline their JS at the moment.
- `data/` and `exports/` are runtime-only and gitignored. The SQLite database lives at `data/autoannotate.db`.

## Coding conventions

- Backend logging: `logger.info(f"[TAG] message")`. Keep tags short (≤ 6 chars) and uppercase.
- Backend errors: `raise HTTPException(status_code, detail)` rather than returning error dicts.
- Frontend errors: `toast(message, 'error')` for user-facing failures.
- SQL: raw queries through the `get_db()` context manager. No ORM.
- Don't add dependencies without strong justification — the goal is to keep `pip install` fast.

## Pull request notes

- Keep changes focused; separate refactors from feature work.
- For backend changes that touch analytics, capture the `/api/projects/{id}/analytics` response before and after — the JSON should remain stable for the same dataset.
- Update the README roadmap if you finish a "Planned" item or add something new worth flagging.

## Reporting bugs

Include: the project's image count + class count, the OS + Python version, and the relevant traceback or browser console error. A screenshot helps for UI bugs.
