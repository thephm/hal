# HAL

HAL tells you who to get back to, who you're losing touch with, and what to remember before you call.

It is a small, fast companion to a folder of Markdown notes about people, such as an Obsidian vault. The notes stay the source of truth. HAL reads them and gives you a quick screen on your phone.

## What it does

- **Today:** the follow-ups you owe, and the people you haven't talked to in a while, and birthdays, anniversaries and death days on their day.
- **Person page:** what to know before a call, readable in ten seconds.
- **Find someone:** swipe in from the right and type part of a name, job, employer or city.
- **Browse:** tap the three lines at the top, or swipe in from the left, for your lists, and the birthdays, anniversaries and death days to come.
- **Follow-ups:** the one next step for someone, with a date, kept in their note.
- **Share:** a person as a contact card (VCF), text, Markdown or PDF, with only the parts you tick.

Search by skill comes second.

## What it leaves out

- **Editing profiles and exploring the network graph.** The notes app already does both well.
- **Projects, boards, status reports, budgets and products.** They only make sense with a team using them.
- **Roles, permissions and multiple languages.** HAL has one user.

## Stack

| Layer | Choice |
|---|---|
| Language | TypeScript, end to end |
| Data | Markdown files with YAML frontmatter, no database |
| Hosting | Your own computer, opened from your phone. Real notes never go to a public host. |

## Build order

1. Today and the person page, with made-up people
2. Speed check on a phone: open in under 3 seconds
3. Read a real notes folder on your own computer
4. Follow-ups saved in the notes
5. Two-week trial: carry on only if it gets used on at least 10 of the 14 days
6. Search by skill

## Docs

- [HAL specification](docs/HAL-spec.md): how the earlier, much larger HAL worked. It is kept for reference and is not the plan. Its migration notes for MongoDB and Render no longer apply.

## Secrets

No credentials and no real people's data belong in this repo. Configuration goes in environment variables, in a local `.env` file that is git-ignored.
