# cod4-demo: UX/UI review

> **Note (2026-11-17).** A record of a review of the UI before its redesign (docs/validation.md, "UI redesign"); it is not
> updated. The bug it starts with and many of its points have been dealt with since, the `infes/` demo folder it names no
> longer exists, and `?reflections=` is no longer a parameter.

The most important finding is a bug. The side kill feed scrolls to the wrong position, so the current
kill is out of view and future kills are shown instead. Fixing that is the top quick win below.

I ran the app with `infes/20260928_inf_vs_deox_citystreets.dm_1` (5v5 plus a spectator, warm-up, knife
round, 22 rounds, many kills). I looked at:

- **States:** the empty page, parsing, warm-up, mid-round (round 8, 15:05), 2D, 3D orbit and follow with
  player models, Match details, the 3D video export dialog.
- **Screen sizes:** 1366×768, 1440×900 and 2560×1080, at real resolution in headless Chrome.

No project files were changed for this review.

## 1. Top 5 quick wins

**Status: all five implemented.**

- **1. Kill feed scroll:** `js/app/replay.js` scrollFeedTo measures relative to the feed box; later
  entries are dimmed (`.map-ev.future`).
- **2. Scoreboard player column:** a fixed 15 rem player column; the clan column is narrower, the
  statistics share the rest; the table scrolls sideways below 62 rem (`css/styles.css`).
- **3. 3D name labels:** the team colour (`--tc`) with a dark outline; the same in the video export.
- **4. Score box:** the score at the playback time ("Score · Round 8"). "Show final score" reveals the
  result and the halves (remembered); a "≈ heuristic" legend sits next to it (`js/c4/ui/overview.js`).
- **5. Technical text:** the map and data details are behind an ⓘ button (shown on their own while
  loading or on a warning). The controls hints of both views fade after 4 s; a message that matters, such
  as "… is not visible", stays. The team panel's helper sentence is the header's tooltip
  (`js/app/infoHint.js`).

Checked at 1440×900 and 1366×768 (2D, 3D with Models, scoreboard) and with the 9 video export cases.

1. **The side kill feed scrolls to the wrong place.** At 15:05 the current entry (15:01) is out of view,
   and the visible list starts at 18:07, i.e. future kills. The code measures the entry's offset relative
   to `#viewer` instead of the feed box. Fix the scroll position and dim future entries (or hide them, with
   a "show all" toggle). *Impact high · Effort S*
2. **Scoreboard player names are cut to "i…" / "d."** at 1440 px; the "Clan" column takes the room. Make
   the player column the wide one, show the clan as a small prefix in team colour, and keep the numbers
   compact. *High · S*
3. **3D name labels have no team colour.** With *Players: Models* you can't tell the teams apart. Colour
   the labels like the 2D dots, with a thin dark outline. *High · S*
4. **The final score (13 : 9) shows from second 0, a spoiler.** The score box should show the score at the
   playback time (the team panel already knows it), with "Final 13 : 9" behind a click or tooltip. The many
   "≈" marks (score box, scoreboard, rounds) need a tooltip or a single legend line. *High · S*
5. **Developer text in the viewport.** "Map: mp_citystreets (224k triangles, 3951 props…)" and "compass
   rectangle from the demo (config string 823)" sit permanently over the map, along with the controls hint
   and, in the side panel, "Click a player to select them…". Move the triangle and data details behind an ⓘ
   button. Show the controls hint for a few seconds after a camera switch, then fade it. Turn the helper
   sentence into a tooltip. *Medium · S*

## 2. Full list by area

### First impression and empty state

- **Empty page.** *Problem:* the drop zone takes only the top third and the rest is black. Nothing says
  what the app offers (2D/3D, models, effects, video export) or which maps have 3D data. *Suggestion:* a
  centred drop zone with three short feature lines and a small screenshot strip, a "supported 3D maps" list
  (from `maps3d/index.json`) and a keyboard-shortcut line. *Medium · S*
- **Opening via link (`?demo=`).** *Problem:* while the demo downloads, the empty drop zone stays visible,
  so nothing looks like it's happening. *Suggestion:* show "Downloading demo… x MB" with progress straight
  away. *Medium · S*
- **Parsing.** *Problem:* the progress bar is a thin line in the top left with small text, on an otherwise
  empty page. *Suggestion:* centre it with a large title (file name, map), a percentage and the current
  step (parsing → analysing → building the 2D map). *Medium · S*
- **Drag and drop after a demo is loaded.** *Problem:* dropping a file onto the viewer gives no visual
  hint. *Suggestion:* an overlay saying "Drop to open another demo". *Low · S*

### Layout and hierarchy

- **Vertical space.** *Problem:* at 1366×768 the header, info bar and two toolbar rows take about 235 px
  (31 %); the 3D viewport keeps about 470 px and the second team list is cut off. *Suggestion:* merge the
  info bar into the header. Map, mode and score go in the middle; server, protocol, date and snapshots move
  into a "Match info" popover. Use one toolbar row (see Toolbar). *High · M*

  ```
  ┌ COD4 DEMO 3D  [2D|3D]   District · S&D   inf.eS 7 : 4 deox  (R8 · 00:21)   [Details][⤓][Open demo][GH] ┐
  ├ [Names][Trails][Kill lines][Grenades ▾]  │ 3D: Camera ▾  Player ▾  [Display ▾] [Sound ▾] [⟲]  ────────────┤
  │                       viewport (max height)                          │ Team panel (live)             │
  │                                                                      │ Kill feed (sync)              │
  ├ [Round ▾] ⏪ ▶ ⏩ 0.5 1 2 4  15:05/34:34  ═══timeline════════════  [ ] [Export video] ──────────────┘
  ```
- **Info bar.** *Problem:* ruleset, server name and date are cut off at 1440 px ("Match Knife MR12 OT3
  (pro…", "Mon Sep 28 22:20:53 2…"). *Suggestion:* show fewer fields with the full text, and the rest in the
  popover above. *Medium · S*
- **Side column.** *Problem:* fixed at about 420 px. At 2560 px everything there is small and the viewport
  is huge; at 1366 px it's too narrow. *Suggestion:* make it resizable or collapsible (a "⟩" button), and
  give it more width and larger type on very wide screens. *Medium · M*

### Toolbar

- **Too many controls in a row.** *Problem:* at 1440 px the 3D toolbar wraps onto three lines; checkboxes,
  selects, a volume slider and buttons alternate without grouping. *Suggestion:* group them:
  - *Overlays* (Names, Trails, Kill lines, Last known, Grenades): one "Overlays ▾" popover with checkboxes,
    or icon toggles with tooltips.
  - *Camera* and *Player* stay visible, since they're used during playback.
  - *Display ▾* (Players Simple/Models, Props, Kill feed, Kill icons, later lighting, shadows and effects)
    as a settings panel.
  - *Sound* as a speaker icon with the volume on hover.
  - *Reset view* as an icon.

  *High · M*
- **Graphics settings.** *Problem:* there is no graphics dialog. Lighting, shadows, effects and reflections
  can only be switched by URL parameters (`?shadows=off`, `?fx=…`, `?lighting=scene`, `?reflections=off`).
  *Suggestion:* expose them in the Display panel, with a short performance note per option (for example
  "shadows ≈ +2 ms"). *Medium · M*
- **2D-only controls.** *Problem:* zoom, rotation and heatmap appear as unlabelled icons inside the map,
  while 3D uses the toolbar. *Suggestion:* the same pattern in both views; view-specific items in the
  toolbar's view group, tooltips with shortcuts (Q/E rotate). *Medium · S*

### 3D viewport

- **Overlapping labels.** *Problem:* in orbit view, names overlap at choke points; at a distance they're
  small with no backing. *Suggestion:*
  - shrink and fade labels with distance;
  - for overlapping labels, show only the nearer one, or offset them vertically;
  - give each label a background pill in its team colour (that also fixes readability on bright walls).

  *Medium · M*
- **Selection.** The orange ring and the "name · weapon" label in follow mode work well. *Problem:* in
  orbit the selected player is hard to find. *Suggestion:* an off-screen arrow at the viewport edge pointing
  to the selected player, and double-click a player to follow them. *Medium · M*
- **Camera modes.** *Problem:* the C key works, but the select gives no hint of the active mode.
  *Suggestion:* a segmented control with icons (Orbit / Free / Follow / First person) and shortcuts 1–4.
  Free camera currently needs a mouse drag, and there's no help for WASD apart from the hint text.
  *Medium · S*
- **In-viewport kill feed.** *Problem:* only in 3D. *Suggestion:* add it to 2D too (the module exists), so
  both views behave the same. *Low · S*

### 2D view

- **Empty space around the map.** *Problem:* the map is square in a wide viewport, and the left and right
  thirds stay black. *Suggestion:* use the space: a mini legend, or optionally the live team list inside the
  viewport when the side column is collapsed. *Low · M*
- **Bomb marker.** *Problem:* the diamond with "?" (bomb state unknown) is cryptic. *Suggestion:* a tooltip
  and a legend entry. *Low · S*
- **Labels.** *Problem:* names include the clan tag ("deox nOObz0r"), which is redundant with the dot
  colour. *Suggestion:* an option to show names without the clan tag (applies to 3D as well). *Low · S*

### Timeline

- **Dense markers.** *Problem:* kills (team-coloured lines), bomb events (triangles) and round boundaries
  are dense and only a few pixels high; you can't tell which round you're in. *Suggestion:*
  - round segments as a separate band with R1…R22 and the winner's colour;
  - kills above, bomb events below the band;
  - a tooltip on hover ("R8 · 15:01 inf.eS NATHZN → deox brosky");
  - zoom to the current round on double-click.

  *High · M*
- **Export range buttons.** *Problem:* "[" and "]" are cryptic. *Suggestion:* label them "Set start" /
  "Set end" (or icons with tooltips), and show the range on the timeline as a draggable band with its
  duration. *Medium · S*
- **Range select.** *Problem:* "Whole match" is easy to miss. *Suggestion:* put the round selector into the
  timeline band (click a round to jump; "R8 only" as a toggle). *Medium · M*

### Team panel and stats

- **"In hand" column.** *Problem:* cut to "M…" / "A…". *Suggestion:* show a weapon icon (the kill-feed
  icons exist), with the name in a tooltip. *High · S*
- **Two dots per row.** *Problem:* the eye toggle ("●" on the left) and the team dot before the name look
  the same. *Suggestion:* use a real eye icon (open/closed) for visibility, and keep only the team dot or the
  coloured name. *Medium · S*
- **Missing live values.** *Suggestion:* health (when the demo has it), alive/dead with time of death, and a
  round K/D next to the match K/D. Ordering by kills or alive status would also help. *Medium · M*
- **Helper sentence.** *Problem:* the permanent note ("Click a player…") costs two lines. *Suggestion:* a
  tooltip or a one-time hint. *Low · S*

### Kill feed (side panel and in the viewport)

- **WARMUP badge.** *Problem:* repeated on every warm-up line, together with dozens of identical warm-up
  kills. *Suggestion:* a section header "Warm-up" instead of the badge per line, collapsed by default. Apply
  the same to the knife round. *Medium · S*
- **Truncated names.** *Problem:* names are cut ("inf.eS param…") when a TEAMKILL badge is present.
  *Suggestion:* a smaller badge ("TK" with a tooltip), and let names take precedence over badges. *Low · S*
- **Scroll sync and spoilers.** *Problem:* see quick win 1. *Suggestion:* also add a "Follow playback"
  toggle; stop auto-scrolling while the user scrolls manually and offer a "Jump to now" button. *High · S*

### Dialogs

- **Match details.**
  - It replaces the whole viewer; a tab per area would do, but there's no indicator of what's live versus
    final.
  - The scoreboard's explanatory paragraph is three lines of small text at the top.
  - *Suggestion:* move it into an ⓘ toggle. Highlight the selected player's row. In Round by Round, drop the
    repeated "inf.eS Defence / deox Attack" per row; show the sides once per half as a section header.

  *Medium · S*
- **Export JSON** gives no confirmation or size. *Suggestion:* a toast ("Saved …json (2.3 MB)"). *Low · S*
- **Export video dialog:** clear, with good defaults and the summary line. *Problem:* the "3 s before, 2 s
  after" inputs are misaligned with the rest; there's no thumbnail of the start frame. *Suggestion:* align
  them, and add a small preview frame. *Low · M*

### Visual design

- **Colours and buttons.** Team blue and red and the orange accent are consistent. *Problem:* orange is used
  both for the primary action (Open demo, Play) and for state (focus ring, warnings, selection), so it
  carries too many meanings. *Suggestion:* orange for primary actions and selection only, yellow for
  warnings. *Low · S*
- **Font sizes.** *Problem:* there are 7–8 different sizes between 10.5 and 14 px in the side panels.
  *Suggestion:* reduce them to a small scale (11/12.5/14/18). *Low · M*
- **Repo link.** *Problem:* the GitHub link uses its own `.gh-link` class without a focus style, while
  `styles.css` already has a `.repo-link` style with `:focus-visible`. *Suggestion:* use `.repo-link`.
  *Low · S*

### Responsiveness

- **Sizes.** *Problem:* `body { min-width: 1100px }`, so anything narrower scrolls horizontally. At
  1366×768 the layout is cramped (see Layout). *Suggestion:*
  - below 1280 px, put the side panel in a drawer and use a single-row toolbar;
  - below 900 px, offer a "playback only" layout: viewport, timeline and the in-viewport kill feed;
  - full mobile/tablet support isn't realistic (WebGL load, 700 MB of data), but a read-only 2D view on a
    tablet would be.

  *Medium · M–L*
- **Browser zoom.** At 125 %, 1440 px becomes about 1150 px, with the same problems as 1366. *Medium*
  (covered by the items above).

### Accessibility

- **Contrast.** Text 15:1, muted 6.4:1, team blue 7.6:1, team red 5.9:1, accent 8.2:1. Only `--dim`
  (#5d6878) at 3.4:1 fails WCAG AA for small text; it's used for notes such as "suicide" and greyed-out
  values. *Suggestion:* raise it to about #7a8697. *Low · S*
- **Colour blindness.** Blue/red is safe for most colour blindness. But dead versus alive (dimmed and struck
  through) and the kill markers on the timeline rely on colour alone. *Suggestion:* add shape cues: ✕ for
  dead, and team markers as ▲ / ●. *Medium · S*
- **Keyboard.**
  - Shortcuts exist (Space, ←/→, V, I/O, C, Q/E, Esc), but are only discoverable through tooltips.
  - Focus styles exist only on inputs and selects; buttons, the team rows and the timeline have none.
  - Team rows can't be selected by keyboard.

  *Suggestion:* `:focus-visible` everywhere, a `?` key with a shortcut overlay, and arrow keys plus Enter in
  the team list. *Medium · M*
- **Screen readers.** Only 2 `aria-` attributes in the app modules. Add labels for icon buttons and the
  timeline (a slider role with the time as its value). *Low · M*

### Feedback and errors

- **Map load errors.** These now name the file and size, but appear only as a small hint in the viewport.
  *Suggestion:* a clear banner with "Retry" and "Show 2D", and the technical details folded away. *Medium · S*
- **Silent fallbacks.** A texture or probe-cells file that fails to load is replaced silently (seen under
  load). *Suggestion:* a small status dot in the viewport ("2 assets fell back") with details on click.
  *Low · S*
- **Model loading.** When *Players: Models* loads, the switch has no visible progress. *Suggestion:* a
  spinner next to the select. *Low · S*

## 3. Bigger ideas

- **Round summary view:** a card per round with a mini 2D map of the kill positions, first blood, a clutch
  marker, the bomb plant and a "jump to round" button. It could replace or extend Round by Round.
- **Player focus mode:** select a player to get a split layout: their first-person 3D view, their stats bar
  (K/D, accuracy from the shot data, damage, time alive) and a list of their kills and deaths as jump marks.
- **Layout presets:** "Analysis" (2D plus all panels), "Cinematic" (3D only, overlays as in the video
  export), "Compact" (laptop).
- **A `?` shortcut overlay** with all keys, and a short first-run tour (3 steps: timeline, 2D/3D, player
  selection).
- **Shareable moments:** "Copy link to this moment" using the existing deep links (`t`, `view`, `focus`,
  `cam`).
- **Heatmaps in 3D:** project the existing 2D heatmaps onto the 3D map's floors.
