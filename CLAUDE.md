# Ballast

An application framework for React Router apps, as a monorepo of packages (see [`README.md`](README.md)). The repository
is public: keep app-specific private details out of code, commits, issues and pull requests.

Releases and changesets are described in [`RELEASING.md`](RELEASING.md).

## Issue tracking (Kanban board)

Work is tracked as GitHub Issues in this repo, on the org-level [Project "Kanban"](https://github.com/orgs/ballast-js/projects/1)
(project number `1`, owner `ballast-js`; new issues are added automatically). Use the `kanban` skill to pick and work
the next issue.

- **Milestones** are shippable increments, numbered in their titles. **Sub-issues** group an issue that decomposes (a
  parent with sub-issues is a tracking issue, closed by hand). **Blocked-by** says what has to finish first, and
  position on the board says what to do first among the rest.
- The **Someday** status is for issues that need a decision, or an app that needs them, before anyone works on them.

When doing work that corresponds to an issue, keep GitHub in sync without waiting to be asked:

- Update the issue's Project `Status` (Someday/Backlog/Ready/In Progress/In Review/Done) as work starts, progresses and
  finishes. Look up IDs with `gh project item-list 1 --owner ballast-js --format json` and
  `gh project field-list 1 --owner ballast-js --format json`, then use `gh project item-edit`.
- Reference the issue in commit messages and PR descriptions (e.g. `Closes #47`).
- If work surfaces that no issue covers, create one with the right label, and milestone if it belongs to one.

## Commits

Keep unrelated changes in separate commits.
