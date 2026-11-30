# HAL

HAL knows everything going on in your projects.

HAL is a people and project tracking app. It brings together:

- **People and organizations:** a relationship manager for the people you work with, the organizations they belong to, how they are related, their work history, skills and interests, and the follow-ups you owe them.
- **Projects:** portfolio and delivery tracking built on that people data, with project rosters, milestones and tasks, Kanban boards, RAID items (risks, actions, issues, decisions), status reports, budgets, department and product impact, and a product catalogue.

HAL supports English and French.

## Stack

HAL is being built as a modern TypeScript app, one feature area at a time.

| Layer | Choice |
|---|---|
| Language | TypeScript, end to end |
| Database | MongoDB Atlas |
| Hosting | Render (web service plus cron jobs) |
| Auth | Session auth with Argon2/bcrypt and Google sign-in |
| Files and photos | Object storage |

Build order:

1. Auth and users
2. People and organizations (read-only)
3. Projects list and dashboard
4. Roster
5. Board and items
6. Milestones and tasks
7. Status reports
8. Budgets and imports
9. Impacts and products
10. Relationships, follow-ups and interests
11. Exports

## Docs

- [HAL specification](docs/HAL-spec.md): roles, authorization rules, the data model, screens, business rules, integrations, and migration notes for the new stack.

## Secrets

No credentials belong in this repo. Configuration such as database connection strings and OAuth client secrets goes in environment variables (on Render, and in a local `.env` file that is git-ignored).
