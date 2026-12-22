---
name: kanban
description: Picks the next startable issue from the Kanban project board (milestones, then blocked-by dependencies) and works it through to a PR
---

## Context

Work for this repository is tracked as GitHub Issues on the org project "Kanban":
https://github.com/orgs/ballast-js/projects/1 (project number `1`, owner `ballast-js`). New issues are added to it
automatically. The board and the repository are both public.

- **Milestones** are shippable increments, titled with a number: `Auth 1: Sessions and rotation`. The number sets their
  order.
- **Sub-issues** group an issue that decomposes into smaller ones. A parent with sub-issues is a _tracking issue_: never
  work it directly, and close it by hand once all its children are Done.
- **Blocked by** relationships say what has to finish first. They are the only source of ordering between issues.
- **Status** is Backlog (not yet startable), Ready (startable), In Progress, In Review, or Done.

## Instructions

To find the next issue to work on, run:

```sh
node scripts/next-ready-issue.ts --promote
```

It picks the earliest open milestone, then the first issue on the board that is Ready, or Backlog with every blocker
resolved (`--promote` moves those to Ready). It never returns closed issues, tracking parents, or blocked issues. An
issue with **no milestone** is picked when an open milestoned issue is blocked by it (the output says `Needed by: #N`),
and, last of all, when nothing in a milestone is startable. It exits 1 when nothing is startable and lists what is
waiting on what; report that to the user rather than working around it.

Only fall back to querying the project by hand if the script fails or its assumptions (project number and owner) no
longer hold.

Once you've selected an issue, change its Status to "In Progress". Look up IDs with
`gh project item-list 1 --owner ballast-js --format json` and
`gh project field-list 1 --owner ballast-js --format json`, then use `gh project item-edit`.

Create a branch off the latest `main` and do whatever is needed to complete the issue. Add a changeset for anything
that changes a published package (see `RELEASING.md`). Make granular commits.

When the work is complete and committed, open a pull request against `main` with "Closes #X" in the description. Move
the issue to "In Review" and tell the user the PR is ready, with its URL. Merging it closes the issue, and the board
moves it to Done. Syncing doesn't close a tracking parent, so if this was its last open child, close it by hand.

### Releases

Merging to `main` publishes nothing, but it updates the **Release packages** pull request, and merging that publishes
everything on `main`. While a milestone is partly merged, tell the user before they merge a release that it would ship
an unfinished feature.
