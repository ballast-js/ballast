# Releasing

Packages share one version (see below), are versioned with [Changesets](https://github.com/changesets/changesets) and published to npm
by `.github/workflows/release.yml`.

## Making a change

1. Run `yarn changeset`, choose the packages and the kind of change, and write a line for the changelog.
2. Commit the file it creates in `.changeset/` with your change.

## Releasing

1. Merging to `main` makes the workflow open (or update) a **Release packages** pull request that bumps versions and
   writes changelogs. CI runs on it.
2. Merge it once CI passes. That publishes every package whose version isn't on npm yet, tags it
   (`@ballast-js/jobs@0.2.0`) and creates a GitHub release.

Publishing uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): the workflow proves who it is to
npm, so there is no npm token to store or rotate.

There is no approval step between the workflow and npm, so whatever can change `main` or the release job can publish.
npm's [staged publishing](https://docs.npmjs.com/staged-publishing) adds one, with 2FA. To go back to it, set
`"stagedPublishing": true` in `.changeset/config.json`; worth doing once others depend on these packages.

## The release app

The workflow opens the release pull request as a GitHub App, because GitHub holds CI on pull requests opened with the
workflow's own token until someone approves it. The app belongs to the `ballast-js` organization, has read and write
access to **Contents** and **Pull requests**, and is installed on this repository only. The repository holds its client
ID in the `RELEASE_APP_CLIENT_ID` variable and a private key in the `RELEASE_APP_PRIVATE_KEY` secret. Without the
variable the workflow still runs, and CI on the release pull request needs **Approve workflows to run**.

## Versions

Everything is `0.x` on purpose: the APIs will still change. While it is, use `minor` for a breaking change and `patch`
for everything else. Don't choose `major` until the decision to go 1.0 has been made, since Changesets would take the
package straight to 1.0.0.

## One version for every package

All the packages are in a Changesets [`fixed`](https://github.com/changesets/changesets/blob/main/docs/fixed-packages.md)
group, as Rails versions its gems: a release of any one releases them all, at the same number, whether or not the others
changed. Name only the packages that did change in your changeset.

Before 1.0, `^0.3.0` doesn't accept 0.4.0, so after a minor release an app updates all its `@ballast-js/*` ranges
together.

## A new package

npm only lets you configure trusted publishing for a package that already exists, so its first version is published
by hand:

```sh
yarn npm login
yarn build
yarn workspace @ballast-js/<name> npm publish --access public
```

Then, on npmjs.com under the package's Settings, add a trusted publisher: GitHub Actions, repository
`ballast-js/ballast`, workflow `release.yml`, with **Allow npm publish** ticked. Later releases are the workflow's.
