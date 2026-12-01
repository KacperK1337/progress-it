# Progress It

Desktop widget: Svelte 5 + TypeScript frontend in `src/`, Tauri (Rust) backend in `src-tauri/`.

## Always

- Add or update tests for every behaviour change. Frontend: Vitest in `src/lib/__tests__/`. Backend: `#[cfg(test)]`
  modules in `src-tauri/src/`.
- Keep `README.md` and in-app help text in sync with user-facing changes.
- No save file migrations. The app is in early development with a single user, so changes to
  `tasks.json` (renamed keys, new shapes) may simply drop old data. Don't add compat code or
  bump `SAVE_VERSION` just to keep old saves loading.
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
