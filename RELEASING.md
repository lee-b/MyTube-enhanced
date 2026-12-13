# Release Process

MyTube follows [Semantic Versioning 2.0.0](https://semver.org/).

## Versioning Scheme

Versions are formatted as `MAJOR.MINOR.PATCH` (e.g., `1.0.0`).

-   **MAJOR**: Incompatible API changes.
-   **MINOR**: Backwards-compatible functionality.
-   **PATCH**: Backwards-compatible bug fixes.

## Fork Versioning (MyTube-enhanced)

This fork tracks upstream releases and versions its own builds as
`<upstream-version>-local<N>`, e.g. `1.11.32-local1`:

-   `<upstream-version>` is the upstream release tag the fork is rebased on.
-   `N` starts at 1 for each new upstream base and goes up for each fork
    release on that same base.

After rebasing onto a new upstream release, reset the suffix to `-local1`
(set the version in `package.json`, `backend/package.json`,
`frontend/package.json` and their lock files, e.g. with
`npm version <x.y.z>-local1 --no-git-tag-version` in each directory).

The update check compares only the numeric `x.y.z` core, so a fork build
counts as up to date with its upstream base and behind the next upstream
release. Fork builds are not published with `release.sh`, which tags and
pushes upstream's Docker Hub images.

Fork migrations: the Drizzle migrator applies only migrations dated after the
last one recorded. After rebasing, number and date fork migrations after
upstream's latest. If a fork migration that already shipped is renumbered,
add its old journal timestamp to `RENUMBERED_FORK_MIGRATIONS` in
`backend/src/db/forkMigrationRenumbering.ts`, and make its SQL idempotent.

## Creating a Release

We use the `scripts/release/release.sh` script to automate the release process. This script handles:
1.  Updating version numbers in `package.json` files.
2.  Creating a git tag.
3.  Building and pushing Docker images.

### Prerequisites

-   Ensure you are on the `master` branch.
-   Ensure your working directory is clean (no uncommitted changes).
-   Ensure you are logged in to Docker Hub (`docker login`).

### Usage

Run the release script with the desired version number:

```bash
./scripts/release/release.sh <version>
```

Example:

```bash
./scripts/release/release.sh 1.2.0
```

Alternatively, you can specify the increment type:

```bash
./scripts/release/release.sh patch  # 1.1.0 -> 1.1.1
./scripts/release/release.sh minor  # 1.1.0 -> 1.2.0
./scripts/release/release.sh major  # 1.1.0 -> 2.0.0
```

### What the Script Does

1.  **Checks** that you are on `master` and have a clean git status.
2.  **Updates** `version` in:
    -   `package.json`
    -   `frontend/package.json`
    -   `backend/package.json`
3.  **Commits** the changes with message `chore(release): v<version>`.
4.  **Tags** the commit with `v<version>`.
5.  **Builds** Docker images for backend and frontend.
6.  **Pushes** images to Docker Hub with tags:
    -   `franklioxygen/mytube:backend-<version>`
    -   `franklioxygen/mytube:backend-latest`
    -   `franklioxygen/mytube:frontend-<version>`
    -   `franklioxygen/mytube:frontend-latest`
