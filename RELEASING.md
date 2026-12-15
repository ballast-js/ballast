# Releasing

Packages are versioned independently with [Changesets](https://github.com/changesets/changesets) and published to npm
by `.github/workflows/release.yml`.

## Making a change

1. Run `yarn changeset`, choose the packages and the kind of change, and write a line for the changelog.
2. Commit the file it creates in `.changeset/` with your change.

## Releasing

1. Merging to `main` makes the workflow open (or update) a **Release packages** pull request that bumps versions and
   writes changelogs. GitHub holds CI on that pull request until someone with write access clicks **Approve workflows
   to run** on it, again after each update. Approve it, and merge once CI passes.
2. Merging that pull request stages every package whose version isn't on npm yet, tags it
   (`@ballast-js/jobs@0.2.0`) and creates a GitHub release.
3. Approve each staged version, with 2FA, under **Staged Packages** on npmjs.com (or `yarn npm stage approve`). It
   isn't installable until then. The tag and GitHub release already exist, so delete them if you reject a version.

Staging uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): the workflow proves who it is to
npm, so there is no npm token to store or rotate.

## Versions

Everything is `0.x` on purpose: the APIs will still change. While it is, use `minor` for a breaking change and `patch`
for everything else. Don't choose `major` until the decision to go 1.0 has been made, since Changesets would take the
package straight to 1.0.0.

## A new package

npm only lets you configure trusted publishing for a package that already exists, so its first version is published
by hand:

```sh
yarn npm login
yarn build
yarn workspace @ballast-js/<name> npm publish --access public
```

Then, on npmjs.com under the package's Settings, add a trusted publisher: GitHub Actions, repository
`ballast-js/ballast`, workflow `release.yml`. Leave **Allow npm publish** unticked: the workflow only stages, which is always allowed. Later
releases are the workflow's to stage and yours to approve.
