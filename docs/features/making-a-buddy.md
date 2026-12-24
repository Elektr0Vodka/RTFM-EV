# Making a buddy

RTFM-EV's own desktop buddies (ElektroVodka, Sarkasper, Richard) are small 3D figures with a terminal for a head. They are built from code: one shared system (body, movements, screen face, parts) and one **preset** per character. A preset is a JSON file with values only. This page is for people who want to add a character to the project; the tools are in the repository so anyone, or their coding agent, can do it.

## House rules

A contributed character must be:

- **An original design.** No copy of an existing character or mascot, also not renamed.
- **Free of logos and brand marks.** Plain lettering is fine.
- **Not a real person**, unless that person agreed to it. Say so in the pull request.
- **Built from the shared parts**, or from new parts made in code. No outside models, textures, fonts or images.
- **Friendly.** Sarcasm is aimed at situations, not at people.

## Where things are

| What | Where |
| ---- | ----- |
| Presets, one file per character | `frontend/src/buddy/own/presets/` |
| The template to start from | `frontend/src/buddy/own/presets/_template.json` |
| The check that reads a preset | `frontend/src/buddy/own/evPreset.ts` |
| The list of characters in the app | `frontend/src/buddy/own/evIds.ts` (ids and names) and `evCharacters.ts` |
| Parts and colours | `evOptions.ts`, `evPalette.ts`, `evParts.ts`, `evModel.ts` in that folder |
| Movements | `evClips.ts` in that folder |
| Lines (translated text) | `frontend/src/i18n/locales/{en,nl,de}.json` |
| The workshop: preview page and screenshots | `frontend/harness/buddies/` |

## Steps

All commands run in `frontend/`.

1. Start from the template:

   ```bash
   npm run buddies:new -- my-buddy "My Buddy"
   ```

   This writes `src/buddy/own/presets/my-buddy.json`.

2. Edit the preset (fields below).
3. Add the id and the name to `evIds.ts`, and an entry to `EV_CHARACTERS` in `evCharacters.ts`, the same way as the three that are there.
4. Look at it in the workshop:

   ```bash
   npm run buddies
   ```

   Open `http://localhost:5198/`. The page shows every character, plays each movement, has the walk-and-knock sequence, the character-cell output and the editor. In the browser console `evShots.all()` writes review screenshots to `docs/plans/buddies/` (not committed; set `BUDDY_SHOTS_DIR` for another folder).

5. Give him lines in his own words, if you want. A line of the app is `buddy_<line>` in the three language files; a character's version is the same key with `__<id>` after it, for example `buddy_dm__my-buddy`. It must use the same placeholders as the plain line. Excuses after wandering off are `buddy_excuse_1__<id>` to `buddy_excuse_6__<id>`. Without his own version he says the plain line. All three languages get the same keys.
6. Run the checks:

   ```bash
   npx vitest run src/test/evPresets.test.ts src/test/evCharacters.test.ts src/test/i18nParity.test.ts
   npm run buddies:check
   ```

   `evPresets.test.ts` reads every file in `presets/`, builds the figure, plays every movement it maps and lays the face into the character cells. A preset that is wrong fails with the reason, for example `options.top: "armour" is not one of "vest", "hoodie", ...`.

## The preset fields

Unknown fields are refused. Text must fit the screen font (ASCII letters, digits and common signs).

| Field | Meaning |
| ----- | ------- |
| `format` | Always `1`. |
| `id` | Lower-case letters, digits and `-`, at most 24. The file is `<id>.json`. |
| `name` | Shown in the buddy list, at most 24 characters. The same in every language. |
| `description` | One line about who this is. Not shown in the app. |
| `options` | His look, see below. An option left out takes ElektroVodka's value. |
| `voice.prompt` | The sign in front of his screen lines, at most 3 characters (`>`, `$`). |
| `voice.bigWord` | The large word of his "read the manual" face, at most 7 characters. |
| `voice.lines` | Optional. His own bottom line on screen for an expression, at most 16 characters, prompt included. Expressions: `idle`, `unimpressed`, `message`, `rtfm`, `pleased`, `asleep`, `talk`, `startled`, `squint`, `listen`, `wink`, `question`, `music`. |
| `habits` | What he does unasked: a list of `{ "action", "weight" }`. A higher weight happens more often. |
| `moves` | Optional. His own movement for an animation name of the buddy player, for example `{ "Congratulate": "fistPump" }`. Without it the family's table in `evFigure.ts` applies. |

Options:

| Option | Allowed |
| ------ | ------- |
| `screen` | `green`, `amber`, `white`, `cyan`, `red`, `violet`, or `"#rrggbb"` |
| `eyes` | `block`, `slant`, `round` |
| `caseColour` | `cream`, `grey`, `graphite`, `sage`, or `"#rrggbb"` |
| `antenna` | `stub`, `whip`, `twin`, `none` |
| `badge` | Text, at most 5 |
| `moustache` | `walrus`, `handlebar`, `trimmed`, `beard`, `none` |
| `moustacheColour`, `hairColour` | `brown`, `black`, `grey`, `blond`, `ginger`, or `"#rrggbb"` |
| `hair` | `tuft`, `sprig`, `brush`, `mohawk`, `curls`, `none` |
| `headwear` | `none`, `cap`, `cap-forward`, `beanie`, `top-hat`, `party-hat`, `headphones` |
| `headwearColour`, `neckwearColour` | `red`, `petrol`, `yellow`, `black`, `purple`, `white`, `grey`, `green`, `blue`, `orange`, or `"#rrggbb"` |
| `glasses` | `none`, `round`, `square`, `shades` |
| `top` | `vest`, `hoodie`, `tshirt`, `sweater`, `cardigan` |
| `topColour` | `petrol`, `burgundy`, `forest`, `mustard`, `charcoal`, `navy`, `black`, or `"#rrggbb"` |
| `chestText` | Text, at most 10; empty for none |
| `neckwear` | `none`, `bowtie`, `tie`, `scarf` |
| `trousers` | `brown`, `dark`, `navy`, `grey`, or `"#rrggbb"` |
| `shoes` | `plain`, `sneakers`, `sneakers-dark` |
| `mug` | `none`, `plain`, `lettered` |
| `mugText` | Text, at most 9 (for a `lettered` mug) |
| `handItem` | `none`, `laptop`, `manual`, `radio` |
| `balloon` | `bubble`, `terminal`, `comic`, `note` |
| `outline` | `dark`, `light`, `sticker`, `none` (the app picks dark or light by the page) |

Movements (`action`): `tap`, `point`, `sip`, `bowtie`, `wipe`, `antenna`, `hop`, `wake`, `perk`, `crossArms`, `chin`, `hips`, `shrug`, `facepalm`, `leanBack`, `judge`, `wince`, `type`, `fistPump`, `wink`, `showManual`, `radioCall`. Some need a thing: `sip` a mug, `bowtie` a bow tie, `type` a laptop, `showManual` a manual, `radioCall` a radio. A habit he cannot do is refused.

## A new part or a new movement

This is code, not preset data.

- **A part** (a hat, a pair of glasses): add its name to the list in `evOptions.ts`, build it in `evParts.ts` from three.js shapes, and attach it in `evModel.ts`. Add the name to this page, and to the editor's translations (`buddy_editor_value_<name>` in three languages) when the editor is in the app. Colours are numbers in `evPalette.ts`.
- **A movement**: add a clip to `EV_ACTIONS` in `evClips.ts`. A clip is a function of time that returns a pose; set `needs` when it requires a thing. `evClearance.test.ts` checks that arms do not pass through the body: add the new movement there.

## What a pull request for a buddy contains

- The preset file, the id and name in `evIds.ts`, and the entry in `evCharacters.ts`.
- Lines in English, Dutch and German, if he has his own.
- Screenshots from the workshop in the pull request text: front, three-quarter, a few movements, the character-cell output.
- A sentence that the design is your own and follows the house rules. For a real person: that they agreed.
- The checks from step 6, and the normal frontend checks (`docs/agents/ci-checks.md`).

A new character is a preset file plus its id and name in `evIds.ts` and one entry in `evCharacters.ts` (step 3): a file alone is not picked up. A preset is read from a file in the repository when the app is built. Loading a preset file in a running app is not possible yet.
