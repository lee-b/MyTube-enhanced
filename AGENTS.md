# Agent notes for MyTube-enhanced

This repository is a fork of upstream MyTube.

- `origin`: git@github.com:lee-b/MyTube-enhanced.git (ours)
- `upstream`: franklioxygen/MyTube

## Fork maintenance: our work is a branch over upstream

Our `master` is always **upstream's latest release plus our commits on top**.
We never merge upstream into our branch. Updates from upstream come in by
**rebasing onto them**:

1. `git fetch upstream --tags`. Pick the newest upstream release tag
   (`vX.Y.Z`).
2. Make sure the working tree is clean. Then run
   `git rebase --rebase-merges vX.Y.Z` on `master`. This keeps our
   feature-branch merge structure.
3. Resolve conflicts so that upstream's structure and behaviour stay intact,
   including its permission and capability gating. Re-apply our feature on
   top of upstream's version; don't revert theirs. Run
   `npx tsc --noEmit` (backend and frontend) after each conflicted step.
   - Locale files: keep both sides' keys. Then regenerate
     `frontend/src/utils/locales/KEY_LIST.md` with
     `UPDATE_KEY_LIST=1 npx vitest run src/utils/locales/__tests__/localeParity.test.ts`.
4. Renumber fork migrations after upstream's, and date them after it, as
   described in RELEASING.md ("Fork Versioning"). The Drizzle migrator skips
   any migration dated before the newest one it has recorded. If a fork
   migration that already shipped gets a new number, list its old journal
   timestamp in `backend/src/db/forkMigrationRenumbering.ts`.
5. Set the version to `X.Y.Z-local1` in the root, `backend/` and `frontend/`
   packages, using `npm version X.Y.Z-local1 --no-git-tag-version` in each.
   Further fork releases on the same base bump `-localN`.
6. Run the full checks:
   - backend: `npx vitest run`, `npx tsc --noEmit`
   - frontend: `npx vitest run`, `npx tsc --noEmit`, `npx eslint .`

   Also boot the backend against a copy of the live database
   (`MYTUBE_BACKEND_DATA_DIR=<copy dir>`) to confirm migrations apply.
   Search needs the network guard built first
   (`node backend/scripts/build-network-guard.cjs`).
7. Push with `git push --force-with-lease origin master`. A rebase rewrites
   history, so the push must be forced.
8. Deploy as described in `~/Infra/AGENTS.md` (MyTube). After a rebase, the
   ai.lan checkout is reset to `origin/master`, not pulled.

Day-to-day work happens on feature or bugfix branches cut from `master`, which
are merged back with `--no-ff`. Don't commit anything that belongs upstream's
history (such as upstream release tags or merges from upstream) onto `master`.
