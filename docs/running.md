# Running HAL

HAL needs [Node.js](https://nodejs.org) 22.18 or newer. There is no build step and no database.

```
npm install
npm start
```

Then open http://localhost:3000. Everyone you see is made up: with no notes folder set, HAL writes a few sample notes to a temporary folder and reads those.

| Setting | What it does | Default |
|---|---|---|
| `HAL_NOTES` | The folder that holds `People` | made-up people |
| `HAL_HOST` | The address to listen on. `0.0.0.0` lets a phone on the same network open HAL | `127.0.0.1`, this computer only |
| `PORT` | The port | `3000` |

HAL has no sign-in yet. With `HAL_HOST=0.0.0.0`, anyone on the network can open it, so use that only with the made-up people for now.

HAL changes only six things, all in a person's note: their follow-up, the `alist` to `flist` tag when you move them to another list, `snoozed_until` when you put off a reminder, `last_contact` when you say you connected, an entry in `skills` or `interests` when you add or remove one, and a new bullet at the top of `## Notes` when you add a note. If it can't be sure nothing else would change, it doesn't save. It re-reads everything in the background, at most once a minute, when a page is opened.

The button at the top of every page switches the look: light, dark, then reading (a warm page with bigger type). Until it is first tapped, HAL follows the device. Each browser remembers its own choice.

**Settings** is at the bottom of the menu. It changes the colour of links and buttons (purple, blue, teal or rose) and turns off parts of Today and of a person's page. This only hides them: nothing changes in your notes. Swipe left to leave it. Each browser remembers its own settings.

To open the menu and browse your lists, or the birthdays, anniversaries and death days of the year ahead, tap the three lines at the top left of any page, or swipe right.

The trail at the top of a page starts at Home, which is Today, and shows the pages you came through. When they don't fit, the oldest fold into a "…": tap it to see them all. Anything picked from a side panel (a list, dates or a search) starts a new trail. Tap any of them to go back there. The phone's Back button closes an open panel, or else goes back a page.

To find someone, swipe left on any page, or tap the magnifying glass, then type any part of their name, job, employer or city. Names come first, accents don't matter, and Enter opens the first one. Swipes on the dates and on Losing touch scroll those instead.

## What it reads

People follow the [hal_md](https://github.com/thephm/hal_md) layout: `People/<slug>/<Name>.md` for the person, with dated files such as `2026-12-31.md` beside it for conversations.

- **Last talked** is the newest dated file, or `last_contact` if that is later.
- **Losing touch** lists people past their limit, the most overdue first and up to 30 of them: `family` 30 days, `alist` 45, `blist` 120, and `friend` 60 for a friend who isn't on a list. The `clist` to `flist` lists have no reminders. A `keep_in_touch: 14` field on a person sets their own limit. Nobody else is listed, and neither is anyone with a `deathday` or tagged `ex`, `deceased`, `avoid`, `dislike`, `arch-nemesis` or `flist`. The line under a card is yellow past the limit and red past twice the limit.
- **The cross on a card** puts off that reminder for a week or a month, which saves `snoozed_until: 2027-01-08` in their note, or moves them down a list. "We connected" sets `last_contact` to today. Follow-ups for them still show. Undo it from their page.
- **Pictures** are the first image under the person's heading, such as `![[media/fiona-obrien.jpg]]`. Without one, HAL looks for a file named after their slug, such as `fiona-obrien.jpg`, beside the note, in a `media` folder or in `Attachments`. JPG, JPEG, PNG, WebP and GIF work. HAL sends the phone a small copy and leaves the original alone.
- **The dates** go five weeks ahead. Anything late counts under today.
- **Birthdays, anniversaries and death days** come from `birthday`, `anniversary` and `deathday` on a person, as `YYYY-MM-DD` or `MM-DD`. Each shows on its own day, with a grey dot under the date (the dots in your colour are follow-ups). February 29 is kept on the 28th in other years. Nobody tagged `ex`, `avoid`, `dislike`, `arch-nemesis` or `flist` is listed.
- **Skills and interests** come from `skills` and `interests` on a person. They show in the order that takes the fewest rows, which changes nothing in the note. One that somebody else living has too is a link to everyone with it. A new one is saved in lower case with hyphens, or the way another person already has it, and a comma adds several at once. "Add" opens a menu of every one in your notes, A to Z, which typing narrows down. The person's own come first, each with a cross to remove it.
- **Open file in Obsidian**, under a person's name, opens their file in Obsidian, if Obsidian has the folder as a vault. On a phone, it needs a vault of the same name on the phone. Settings can switch it to the app this computer has for `.md` files and only works on the computer that runs HAL.
- **Share**, the icon beside the look button on a person's page, makes a file about them: VCF (the contact format phones and address books read), text, Markdown or PDF. The Markdown one is laid out as the `Person.md` template in `hal_md`, tagged only `person`, with what you leave out empty. You tick what goes in. Notes and follow-ups start unticked; the list they are on, when you last talked, how close the people they know are and what is in your conversation files are never offered. Download saves the file. Where the browser can hand it to another app there is also a Share button; browsers don't allow that for VCF, or on a phone that reaches HAL over plain `http`. A PDF can't show emoji, or scripts such as Chinese or Arabic.
- **Long notes** show three lines. Tap one to open or close it.
- **More details**, above the cards of people, adds where each works now and since when. On a company's page it adds their years there. The phone remembers your choice.
- **Cities** come from `city` on a person. A city named under `## Positions` is a link too, when someone in your notes lives there. Tapping one lists everyone living who has the same city, whatever the accents or capitals.
- **Companies** come from `## Positions`, written as `Fry Cook, [[Krusty Krab]], [[Bikini Bottom]], 1990 to 1993`. The first link is the company, and tapping it lists everyone you know there. `#current` or `to now` puts someone under People; everyone else is under Alumni. Ending the line with `#retired` shows "Retired from" and the company on their card and page. Tagging the person `retired` instead shows "Retired" and their last company. A company without a link is recognized if another note links to it.
- **Notes** are the bullets under `## Notes`, and the latest dated line under `## Life Events`. One you add goes on top with the day, as `- 2027-01-08: Likes oak`. Start it with another day to use that one instead.

A follow-up is the one next step for someone, kept in their note. HAL writes it when you save one, and you can also type it in Obsidian:

```
followup_title: Call about the pilot customer list
followup_date: 2026-12-31
```

It needs the date to show up. Ticking it off empties both fields and adds a line at the top of `## Notes`, with the day it was done:

```
- [x] 2026-12-31: Call about the pilot customer list
```

It stays on the page, crossed out, until the day is over, and tapping the circle again puts it back. Saving a new follow-up over one that isn't ticked off replaces it, and HAL tells you which one first.

## Checking a change

`npm test` runs the tests and `npm run check` checks the types.
