# Merge window

A small flying game for the side rail of [Infinitary](https://getinfinitary.com/). You fly the first mate through the gaps between stacks of changes. Each gap you clear merges a change.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="gameplay-light.png">
  <img src="gameplay-dark.png" width="320" alt="Merge window in play. The first mate, a small wireframe cube, flies toward a gap in a stack of changes, with a bug behind it and a merge conflict ahead. Eight changes are merged so far.">
</picture>

## Add it to your Infinitary

Say this to your first mate:

> Add the panel from https://github.com/sethyanow/merge-window

Infinitary fetches the panel, checks it and shows you a card. Press **Add it**. The panel goes to the bottom of your left rail.

- **GitHub says the repository was not found:** open Settings → Integrations and sign in to GitHub with an account that can open this page.
- **The name is taken:** your personal workspace already has a panel folder called `merge-window`. Rename that folder or take it out first.
- **You would rather use a folder:** clone this repository into a folder called `merge-window`. Then ask your first mate to add the panel from that folder.

## Play

- Space, Enter, W, the up arrow or a click flaps. P pauses.
- Gentle, Standard and Sharp change the gap and the speed. Each keeps its own best score.
- Autopilot plays for you. A run it helped with does not count as a best score.

## What it can see

Nothing of yours. It reads no tasks or projects, and it uses no network and no account. It saves your difficulty and best scores inside your own Infinitary.

## Update or remove it

- **Update:** say the same sentence again, with the same address.
- **Remove:** Settings → Panels → ⋯ → Remove. This also deletes your saved scores.

Tested with Infinitary 0.8.24-alpha.303. [MIT license](LICENSE).
