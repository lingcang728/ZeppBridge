# Contributing · 参与贡献

Open an issue before starting non-trivial changes; report security issues privately via [SECURITY.md](SECURITY.md). Read [AGENTS.md](AGENTS.md) before submitting code.

- Target `main` with clean, focused PRs.
- Run frontend and Rust workspace checks (`npm run build`, `npm test`, `npm run test:functions`, `npm run i18n:check`, `npm run docs:check`, `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace --locked`).
- Write Chinese and English UI copy via `defineMessages` and run `npm run i18n:check -- --write-pending` (do not machine-translate pending locale packs).
- Use synthetic test data only; missing health values must render as `—` or an explicit empty state, never `0`.
- Maintainers handle version bumps, release notes, and tags. Contributions are licensed under [LICENSE](LICENSE).
