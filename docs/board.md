# Progress board

The [public board](https://github.com/users/Anomeon/projects/1) shows what we are doing right now, what comes next and what is already live.

**Definition of done: deployed to production.** Finished code that is not deployed is not done.

## Columns

| Column | What it means | Who moves a card here |
|---|---|---|
| **Later** | an idea or a planned task, the default for every new task | whoever creates the task |
| **Next** | chosen to be done soon, the most important on top | the user |
| **In progress** | being worked on right now | the agent |
| **Testing / Review** | finished by the agent, needs the user's attention | the agent |
| **Ready** | approved, waiting for the next deployment | the user |
| **Done** | deployed to production | the agent, after a deployment |

```text
Later → Next → In progress → Testing / Review → Ready → Done
          ↑                          │
          └────── needs changes ─────┘
```

## For the user

- **Prioritize:** move tasks from Later to Next and put the most important one on top.
- **Review:** open a card in Testing / Review and follow its "How to test" steps.
  - All good: move it to Ready.
  - Needs changes: write a comment saying what is wrong and move it back to Next, on top.
- **Deploy:** when enough tasks are in Ready, ask for a deployment.

## For the agent

1. Take the top card from Next and move it to In progress **before** starting. Work on one card at a time.
2. If the card was returned, read the latest comments first.
3. Tick off finished steps in the issue as you go.
4. When the work is finished and `mise run check` passes, add a comment and move the card to Testing / Review. The comment says what changed, how to test it, and what was not checked.
5. After a deployment, check that production works, then move the deployed cards from Ready to Done and make sure their issues are closed.

The agent does not:
- take tasks from Later. If Next is empty, it asks the user what to do;
- move cards to Next or Ready, because those are the user's decisions;
- deploy without the user's request;
- close an issue before it is deployed.

If the agent is blocked, the card stays in In progress with a comment that says what is needed and from whom.

## Tasks

- One task is one result that can be tested separately.
- A task says what we want, why, and how to tell that it works.
- A new idea that comes up during work becomes a separate task in Later. It does not grow the current one.
- A big step from the [plan](plan.md) is a parent issue with small sub-issues. It stays in In progress while its sub-issues are being worked on.
- Titles have no numbers: the order is set by the board, so a new task can go anywhere.
- Titles, descriptions and comments are in English.

## Branches

```text
main  ──────────────●──────────────●──   production
                   ↑ deployment   ↑
dev   ──●──●──●────┴────●──●──────┴──   approved work is collected here
        ↑  ↑
      7-timeline, 8-player               one branch per task
```

| Column | What happens in git |
|---|---|
| **In progress** | the agent creates a task branch from `dev` |
| **Testing / Review** | a pull request into `dev` is open and CI is green |
| **Ready** | the user approved, the agent merged the branch into `dev` |
| **Done** | `dev` is merged into `main`, deployed and checked |

- A branch is named after its issue: `7-timeline`.
- Nobody pushes directly to `main` or `dev`. Changes arrive through a pull request with green CI.
- CI checks a pull request already merged with its target, so nothing runs again after the merge. GitHub makes sure of it for `dev`: if `dev` has moved on, press **Update branch** and wait for CI. Update only the pull request that goes in next, not all of them.
- `main` has no such rule: every release adds a merge commit that `dev` does not have, so `dev` would always look outdated. If an urgent fix gets into `main` while a release is open, run the release checks again.
- Each pull request goes into `dev` as one commit (squash). `dev` goes into `main` as a regular merge commit, otherwise the branches drift apart.
- Only work that can be deployed goes into `dev`, because everything in it ships together.
- The last pull request for an issue says `Closes #<issue>` in its description, earlier ones say `Part of #<issue>`. The description becomes the squash commit message. GitHub closes the issue when the commit reaches `main`, which matches our definition of done.
- Urgent production fix: branch from `main`, pull request into `main`, then merge `main` back into `dev` right away.

## Deployment

A deployment merges `dev` into `main` and ships everything in Ready at once. If production breaks, we roll back, and the cards go back to Next with a comment explaining what happened.
