# Progress It

Desktop widget: Svelte 5 + TypeScript frontend in `src/`, Tauri (Rust) backend in `src-tauri/`.

## Always

- Add or update tests for every behaviour change. Frontend: Vitest in `src/lib/__tests__/`. Backend: `#[cfg(test)]`
  modules in `src-tauri/src/`.
- Keep `README.md` and in-app help text in sync with user-facing changes.
- Never care about old saved data. The app is in early development and only its author uses it,
  and they recreate tasks from scratch. Any change to `tasks.json` may break old data in any way:
  dropped, reset, or loaded with a different meaning (e.g. units changed). Don't add migrations
  or compat code, don't bump `SAVE_VERSION` to keep old saves loading, don't touch the local save
  file, and don't raise old data breaking as an issue in reviews or summaries.
- Never care about commit messages. Don't review, flag, reword or amend them; any message is fine.
- Before calling work done, run the same checks as the PR workflows (`.github/workflows/frontend.yml` and
  `backend.yml`) and make them pass.

### Frontend (repo root)

```sh
npm run format        # fix formatting first
npm run format:check
npm run lint
npm run check
npm test
```

### Backend (in `src-tauri/`)

`dist/` must exist (`mkdir -p dist` from the repo root) for Tauri to build.

```sh
cargo fmt             # fix formatting first
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```
