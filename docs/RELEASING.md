# Release Process

This repository publishes GitHub Releases from semantic-version Git tags.

## Before creating a release

1. Review the changes included in the release.
2. Confirm the Validate static app workflow passes on main.
3. Confirm the production Cloudflare Pages deployment is healthy and the latest deployment commit matches the reviewed source.
4. Verify the Supabase Edge Function health version and any Firebase configuration/rules separately. Core website API traffic must not depend on an Apps Script fallback; legacy Apps Script source is retained for historical migration only.
5. Update the relevant sections of CHANGELOG.md.
6. Confirm the intended version and whether it is a prerelease.

## Version format

Use vMAJOR.MINOR.PATCH:

- MAJOR for incompatible changes.
- MINOR for backward-compatible features.
- PATCH for backward-compatible fixes.

Use a prerelease suffix when appropriate, for example v1.0.0-rc.1.

## Publish

Create and push an annotated Git tag from the reviewed commit:

    git tag -a v1.0.0 -m "Medical Admission Pro v1.0.0"
    git push origin v1.0.0

Pushing a matching v*.*.* tag starts the Publish tagged release workflow. It generates release notes using the categories in .github/release.yml and publishes the GitHub Release. A tag with a hyphenated suffix is marked as a prerelease.

Do not tag an unreviewed or unvalidated commit. Do not publish a release merely to populate an empty Releases page.

## After publishing

- Check the release page and generated notes.
- Add the published version and date to the release history in CHANGELOG.md.
- Confirm the website and any separately deployed backend are running the intended version.


## Backend release verification

For a backend-related release, record the Supabase `mat-api` health version, verify the production Pages deployment commit, and run the relevant routing and safe end-to-end tests. HTTP 200 from the health endpoint does not certify every feature. Check [backend action inventory](backend-action-migration-inventory.md) for unsupported actions and data-import boundaries.
