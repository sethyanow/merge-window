# Working on Merge window

This repository is one Infinitary panel. Infinitary adds it straight from the default branch.

- Keep `manifest.json` and `panel.tsx` at the top. The installer reads nothing else as the panel.
- Import only React, `@infinitary/ui`, `@infinitary/contracts` and files in this repository.
- Do not add `server.ts`, links between files, or a build step. The installer refuses the first two.
- Rules live in `game.ts`, drawing in `draw.ts`, and controls and saved scores in `panel.tsx`.
- Raise `version` in `manifest.json` with every change, so people can tell which one they have.
- Draw both preview pictures and record `gameplay.gif` again when the panel looks different. Use made-up scores.
- Leave `gameplay.gif` out of the copy when listing the panel in Community. The share check there refuses moving pictures.
- Write every file, commit and pull request for a stranger. Leave out names, addresses, computer names and folder paths.
