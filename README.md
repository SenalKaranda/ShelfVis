# ShelfVis

A planner for shelving units and front-opening stacking bins. You work on one shelf at a time:

- See the shelf from the front, as large as the window allows. A plan above it shows the same shelf from above, so you can see what stands behind what.
- Add bins from the **Add** cards in the left rail: click a size, or drag it onto a shelf.
- Push things to the back of a shelf, so a second row can stand in front of them, and put smaller things on top of larger ones.
- Send things to other shelves by dropping them on the room map.
- Label each bin and list what's inside.

The app refuses arrangements that can't exist physically, and tells you why. Examples:

- A stack taller than the shelf's clear height.
- A bin deeper than the shelf.
- Two things overlapping, side to side and front to back.
- Something stacked on a thing that is smaller than it, or on an open bin (ReadySpace, AkroBins) of another size.

Everything is saved in the browser's `localStorage`. Each person who opens the app gets their own layouts, their own bin sizes (Custom bins) and their own saved custom items. Nothing is sent anywhere, so a backup file is the only copy outside that browser: see [Backups](#backups).

## The first visit

A browser with nothing saved opens on the setup, not on an example room. It has three steps and cannot be skipped:

1. **Shelving.** First, inches or centimetres (see [Inches and centimetres](#inches-and-centimetres)). Then how many units, the size of a shelf, how many tiers, the clear height between them, and whether the top is open. The size buttons fill in the width and depth of common wire and garage shelving; those are the nominal sizes on the box, so measure the space you can really use. The clear height has no default, because no maker publishes it: measure from the top of one shelf to the underside of the next. Tiers can each have their own height.
2. **Bins of your own.** ReadySpace and AkroBins sizes are built in, so there is nothing to pick here: you find them under **Add** in the app. This step is only for bins that are in neither list. **Add a bin** adds an empty row for a code, a name and the outside sizes; a code may be used once. With no rows it is "Skip for now". A row that turns out to be a built-in size, or one you already have, is not added a second time, and says so.
3. **Your data.** Where the plan is kept, what can delete it, and a name for the room (it is called "Default" unless you say otherwise). Finishing also asks the browser to keep the data.

**Have a backup file? Restore it**, on the first step, puts back a full backup (or a single exported layout) and skips the setup.

Later, **Setup → Run setup again…** goes through the same steps to make another layout; the ones you have stay as they are. In the layout list, **New layout (same shelves)** makes an empty copy of the room you are in. Bin sizes need no copying: they are the same in every layout.

## Inches and centimetres

One choice for the whole app: the **in | cm** switch in the top bar, and the same choice at the top of the setup.

- **The first visit** starts in inches where the browser's language says the United States, Liberia or Myanmar, and in centimetres everywhere else. Whatever you choose after that is remembered, and is part of a full backup.
- **Nothing stored changes.** Every size is kept in inches, in the browser and in every file, whichever unit is shown. Switching converts nothing and rounds nothing; a file made in one unit opens the same in the other.
- **Centimetres are shown to one decimal** (`41.9 cm`, `42 cm`); inches to three (`14.75″`). The app and its drawings (on screen, and the PNG, SVG and printed ones) write inches with ″; what is plain text (messages, tooltips, the text export, CSV) writes a straight `"`. Only what is shown is rounded: a size typed as 42 cm is kept as 42 ÷ 2.54 in and reads as 42 again, and a field you leave as it is keeps its exact value.
- **Typing a size:** a bare number is in the unit shown. A unit you write wins, in either mode: `375 mm`, `37.5 cm`, `14 3/4 in`, `14 3/4"`, `2 ft`. Tape-measure fractions (`14 3/4`, `14¾`) and a decimal comma (`37,5`) are read.
- **Everything follows it:** the drawing, the ruler (which picks a readable step: 1, 2, 5, 10, 25, 50… cm), the plan, messages, search, and the exports, each of which says which unit it is in. Limits are round in the unit shown (the setup takes a shelf up to 240 in, or 600 cm, wide).
- **Snapping** offers round steps of the unit: 1/8, 1/4, 1/2 or 1 in; 0.5, 1 or 2 cm. A room set up in centimetres starts at 0.5 cm, one set up in inches at 1/4 in. Shift + arrow moves a thing 1 in or 1 cm.
- **Shelving presets keep their names**, which are their sizes in inches, with the size in whole centimetres beside them: "Wire shelving 48 × 24 in (122 × 61 cm)". The built-in bin sizes are the makers' inch sizes, shown converted.

## Features

- **Bin sizes are built in:** the seven ReadySpace stacking bins (XS to XL), the twelve AkroBins (30210 to 30270, coded by their model number), the eight IKEA SAMLA boxes (1 to 130 litres, coded S1L to S130L) and sixteen Sterilite clear boxes (Storage Box, ClearView Latch and Gasket Box, coded by their four-digit model number), with the makers' published outside sizes. Akro-Mils publishes no sizes for ReadySpace itself: each is the size Akro-Mils publishes for the AkroBin it matches (the retail listings round, to 11" deep for the M, MW and MT, which are 10 7/8"). The lidded boxes are listed with the lid on: width is the long side, across the front. For SAMLA that is taller than IKEA's headline size, which leaves the lid out (the 5 l is 6" here, not 5 1/2"): the lid is on when a box stands on a shelf, and whatever goes on top stands on it. AkroBins saved under the short codes of earlier versions (210, 239…) are recognised as these. They are under **Add** in every layout and cannot be edited.
- **Custom bins:** sizes of your own, for bins in neither list. They are listed under **Custom** in the left rail, not under Add. They are kept beside the layouts, not in them, so every layout has them, and changing a size changes it everywhere (ShelfVis asks first if bins would stop fitting, and says in which layouts). A code is used once among Custom bins; it may equal a built-in code, and the two are then told apart by where they are listed.
- **Add:** one card per built-in size, grouped under ReadySpace, AkroBins, IKEA SAMLA and Sterilite (with a small heading for each Sterilite series). The list at the top ticks which lines are shown, for example only the brand you own; with none ticked, Add says so and offers them all. A line's heading folds its cards away and brings them back. Both are preferences of the browser: they change what is offered, never what is on the shelves. A line that is new to you is shown if you have never unticked one, and left unticked if you have, so a short list stays short. (A preference or backup saved while Add also listed your own sizes has a third flag, `mine`; it is read and ignored.)
- **Setup → Bins:** the place to manage sizes. Under Custom bins: **Add a bin**, edit, delete. Under each built-in line: the sizes as published, how many you own, a colour, and **Copy to Custom bins** for a bin that measures differently. **In plan** is how many bins of that size the open layout has (on shelves and in holding). It is not added up across layouts, because layouts are often other plans for the same room; with more than one layout, hover the number to see each of them ("In this layout: 3 · Garage: 2 · Plan B: 0"). A size that still has bins in any layout cannot be deleted; the message says which layouts and how many. Sizes are typed in the unit shown, and accept tape-measure fractions such as `14 3/4`.
- **Rotate:** any stack or custom item can be turned a quarter, so its depth is across the front: **Rotate** in the inspector, or `R`. A whole stack turns together, and Undo turns it back. Anything turned carries a round-arrow badge at its top corner in the front view (18 px across, whatever the zoom; hover: "Turned 90°"), and in the SVG, PNG and printed drawings; where the badge would cover a label it sits just above the box instead. Turned sizes are what every check, the plan, the room map and the exports use; the exports say "turned". A new bin or item that is too deep for the shelf but fits turned is put down turned, and a message says so. Open-fronted bins (ReadySpace, AkroBins) can be turned as well; the inspector then notes that the opening faces the side.
- **Front to back:** everything new is put down at the front edge of its shelf. Select a stack or an item and **Push to back** (in the inspector, or `B`) slides it straight back, to the back of the shelf or up against whatever stands behind it; **Pull to front** (`F`) is the reverse. `Alt`+`↑` and `Alt`+`↓` move it back or forward by the snap step (with `Shift`, by 1 in or 1 cm), and the plan (below) lets you drag it anywhere. A move that cannot be made, by these or by the arrow keys from side to side, says which way it cannot go and what is in the way: "Can't go further forward: the 30239 stack ×2 is right in front of it.", "Can't go further left: the S11L bin is right beside it (a 0.25" gap is kept).", or "It is at the front edge already." Where there is some room that way but less than the step, it says how much is free, and nothing moves. The inspector's *Front to back* section says where it stands in words ("At the front", "6″ from the front", "At the back") and what is in front of it or behind it.
  - **What is in whose way:** two things clash only if they overlap from side to side *and* from front to back. Things one behind the other may touch: the gap of **Placement rules** is kept side to side only. Nothing may reach past the back of the shelf. A drop in the front view that lands on taken space pushes aside only the things in the same row (the ones it shares depth with); a thing moved along its shelf keeps its distance from the front, and a thing moved to another shelf lands at the front.
  - **In the front view** a thing that stands behind another is drawn pale. Where it is hidden, a dashed outline shows its shape over what is in front of it; where its top is in plain view, a line on it starting with ↑ says how far back it stands; and a thing that stands back with nothing in front of it has its distance written on the board under it. What shows of a thing behind can be clicked and dragged like anything else, and it can be dropped on: a drop goes to what the front view shows under the pointer. Where the pointer is on a thing in front, that is the one; above it, on a taller stack behind that shows over it, it is that stack, and a drop on the top half of its top thing puts it on that stack, at the back. Above everything, it is the tallest of them, whose top is the first one under the pointer.
  - **Free space:** the "N free" figure over the shelf is the width that is clear from front to back, after the side-to-side gap. Room in front of or behind something is not counted, because how much of it you can use depends on how deep the next thing is. Hover it for the same explanation.
- **Smaller things on larger ones:** anything may stand on a thing with a flat top that is at least as wide and as deep as it is, as the two stand (after turning): a small lidded box on a larger one, a box on a custom item, an item on a box. As large is allowed, larger is not. Lidded boxes (SAMLA, Sterilite) have a flat top. Open bins (ReadySpace, AkroBins) do not: only bins of their own size go on them, exactly as before. A Custom bin has a flat top only if you tick **Flat top** for it (in Setup → Bins, the New → Bin size dialog, or the inspector); a custom item has one unless you tick **Nothing goes on top of it** (in its dialog or the inspector; for a saved item, every copy follows it). A thing on a flat top is centred on it from side to side, with its front lined up with the front of the column, and does not sink into it: stack overlap is only for bins of one size. Drop it on the top of the column to put it there.
  - **One bin that carries nothing:** a placed bin can say **Nothing goes on top of it** (a tick in the inspector, under the line about its top): a fragile tote, or one full of books. Then nothing at all goes on that bin, not even another of its size; other bins of its size are not changed. A drop aimed at it goes beside it and says why ("Nothing goes on top of B-004 (it says so).", with its label instead where it has one). Ticked while things stand on it, it asks first ("2 things stand on B-004. Move them to Holding?"): **Move to Holding** takes them off, as the stack they were, in one step that Undo takes back; **Cancel** leaves everything as it was. A layout file in which something stands on such a bin opens as it is, with that under Problems. The text export and the printed list say "nothing on top" for it, and for an item that says so.
  - **Aim at the top:** in the front view, a drop goes on top of a column only when the pointer is at or above the middle of the column's top thing. Aimed lower, it goes on the floor beside the column, pushing neighbours aside as any floor drop does; where the top would have taken it, the label that follows the pointer says "Aim at its top to stack it." A drop between two things of a stack that may take it there (an identical bin between two others) still goes in at that level. In the plan, a drop on a shape goes on top of it, and a click on an **Add** card is not affected. A thing that fits only turned is turned as it lands, and a message says so; a refusal says why in so many words ("An AkroBin has an open top: only AkroBins of the same size go on it.", "Too wide for the top of the S5L bin: 15.5″ wide on 11″."). The things of such a column come off one at a time, from the top or from between two that can stand on each other; the whole column, with **Shift**+drag. Its whole height has to fit under the shelf above.
  - **The switch:** "Smaller things on larger ones" is in each layout's **Setup → Placement rules**, on unless you switch it off, also in layouts made before it existed (it only ever allows more, so nothing that stood before is wrong now). Switching it off moves nothing: each thing that stood by it is listed under Problems, saying so, until it is taken off or the switch is on again.
- **Stacking rule:** each layout stacks only identical bins, unless **Setup → Placement rules** is set to also stack boxes that share a lid. Then a box may go on another size that takes the same lid, in any order. The built-in sizes share a lid only where the maker says so in writing (the **Stacks with** column in Setup → Bins shows which); for a Custom bin you choose what it stacks with there. A mixed stack is as wide and deep as its largest box, and as tall as its boxes together, less each one's stack overlap. It is named by its layers, bottom first, a run of one size written once with how many: "S11L+S1L", "S5L×2+S1L", or S5L+"Lamp" with an item on it, in the plan, in messages ("the S11L+S1L stack") and in the text export ("4244+4243 stack"). A count at the end of a name, as in "30239 stack ×2" or "Lamp" ×3, is only ever for a stack of one kind. Switching back to identical bins moves nothing: each mixed stack that smaller-on-larger does not allow either is listed under Problems until it is taken apart. (With smaller-on-larger on, two lidded boxes of the same width and depth stand on each other whatever their lids.) Identical bins, boxes that share a lid and copies of one item stand the same way round; a thing on a flat top may stand turned on an unturned one (it is put down so when it fits only that way), and **Rotate** turns a whole column together.
- **Owned counts** are one number per size for all layouts. Each layout compares its own plan with it.
- **The left rail** is one scrolling column: the room map, Problems, Add, Custom. Nothing in it scrolls inside itself. The heading of the part you are in stays at the top, and each heading folds its part away (remembered in this browser). Something dragged to the top or bottom edge of the rail scrolls it, so a row at the bottom of Custom can still be taken up to the room map.
  - **Problems** says how many there are in its heading, lists the first five (the first two in a window at most 860 px tall inside, so that **Add** stays in sight), and **Show all N** lists the rest. The counts in the rail and over the shelf, and **Show problems** in a message, open it, scroll to it and flash it.
  - **Find a size:** the box at the top of Add narrows Add and Custom together, by code ("3023"), by name ("samla", "monitor") or by size in the unit you are using ("11x5.5", "28 x 14 cm"). Press `A` to go there; Esc empties it. Folded lines show what was found. Sizes found in lines that are not ticked are never dropped silently: "3 more in hidden lines (AkroBins)" with **Show them**, which lists them for that search without changing what is ticked.
- **Custom:** the one section of the left rail for things of your own, in every layout. Your bin sizes come first, then your saved items; click one to put it on the shelf in view, or drag it onto a shelf, the room map or holding. With both kinds in the list, the small headings *Bins* and *Items* say which is which.
  - **Bin sizes** behave like the built-in ones: bins of a size stack on each other and are counted (planned / owned). **New → Bin size** adds one without leaving the shelf: code, width, depth, height, whether it has a flat top, a name if you like; the colour is picked for you. The pencil on a size opens it in Setup → Bins, where stack overlap, the flat top, how many you own and the colour are; the × deletes a size no layout uses.
  - **Items** are things that are not bins: laptops, monitors, bags and so on, with your own dimensions. **New → Item** makes one. Smaller things may stand on an item unless you tick **Nothing goes on top of it** (a lamp, a bag). Copies of the same saved item stack on each other whatever their size where its **Copies stack** is on (below).
- **Saved items and their copies:** save one from the **New → Item** dialog ("Save to Custom" is ticked by default) or with **Save to Custom** on a selected item. Each one you place from Custom is a *copy*: it has its own ID, contents, notes and place, and takes its name, size, colour, "Copies stack" and "Nothing goes on top of it" from the saved item. The row under Custom says how many copies this layout has, and the inspector says "Copy of …" on each.
  - **Changing the saved item** (the pencil under Custom) changes every copy, in every layout. If it has copies, a dialog first says how many, in which layouts, and what would no longer fit in each; **Update all** applies it, **Cancel** leaves everything alone. Like a change to a bin size, this is not on Ctrl+Z: the message that follows has **Undo**.
  - **Changing a copy** in the inspector (name, size, colour, Copies stack, Nothing goes on top of it) asks: **Change all N copies** changes the saved item, with the same summary; **Only this one** makes that item one of its own, which no longer follows the saved item (that one is an ordinary undo step). A copy's name is asked about when you leave the field. If the change means it can no longer stand where it is in a stack, it is taken off: beside the stack if the shelf has room, otherwise into holding, and the message says which. Ticking **Nothing goes on top of it** on a copy that carries something is the exception: the copy stays where it is, and what stands on it goes to Holding. With **Only this one** you are asked first, as for a bin ("1 thing stands on "Paper ream". Move it to Holding?"). With **Change all N copies**, the summary says how many things stand on copies in the open layout (they go to Holding, as one step Ctrl+Z takes back) and lists the problems it leaves in the other layouts, where nothing is moved. Taking a copy off a stack is refused, as for anything else, where what stood on it could not stand on what is under it.
  - **Deleting a saved item** that has copies asks first. The copies stay where they are and stop following anything; Undo on the message makes them copies again.
  - **Copies stack** is an option of the saved item, off unless you switch it on. With it on, a copy clicked or dropped onto a stack of the same item goes on top, like identical bins; anything else lands beside. A stack's height is the sum of its copies, and the shelf's headroom and the open-top rule apply to it. Rotate turns the whole stack. Each copy in a stack is selected, edited, moved and counted on its own, and is a line of its own in the list, the CSV and the search.
- **Rack setup:** the setup builds the units you describe. Afterwards add any number of units, each with any number of shelves. Only the top shelf of a unit can be an open top, which can go up to the ceiling. The size in the shelf's header opens the settings for that one shelf.
- **Readable labels:** nothing on the shelf is drawn smaller than 10 px. A label that does not fit is cut with an ellipsis (hover for all of it); something too thin to write on, such as a laptop lying flat, is named just above it.
- **Plan:** press **Plan** or `V`. It sits above the front view and shows the shelf from above, at the same scale: the back of the shelf at the top, the front edge at the bottom, every stack and item where it stands. A smaller thing on top of a larger one is outlined inside it. A thing that reaches past the back is red. Hover a shape for what it is, how wide and deep it is, where it stands and how much room is left behind it. Click a shape to select it (the thing on top that you click, or with Shift the whole column), drag it to move it in both directions, or drop something from Add or Custom on it. A drag in the plan snaps to the snap step, to the front and back edges and the ends of the shelf, and to the sides, fronts and backs of the things near it; it never pushes anything aside, and a drop that would clash is refused with the reason. The plan is off when you start, because most shelves are one row deep and the front view then gets the whole height; it opens by itself the first time in a visit that you move something front to back (Push to back, Pull to front, `Alt`+arrows), and `V` shows or hides it at any time (remembered in this browser).
- **Zoom:** `+`, `−` and `0` (Fit), or the buttons in the shelf's header. Zooming keeps the middle of what you see where it is, or brings the selected bin to the middle. While the shelf is larger than the window, a small overview in the header shows where you are: drag its frame, or click where you want to look. Dragging empty space on the shelf moves it too, and so do the wheel and the trackpad. There are no scrollbars.
- **Line up a shelf:** four buttons in the shelf's header push everything left or right, centre it, or spread it evenly. They work row by row: a thing slides only as far as the things it shares depth with allow, so it never passes or lands on one of them, and it may slide past something that stands wholly in front of or behind it. **Spread** spreads each row over the whole shelf on its own (a thing alone in its row goes in the middle). Things that stand partly behind one another, so that they make no clear row, are left where they are, and a message says so.
- **Problems and counts:** problems are listed under the room map; click one to go to the stack it is about. Each **Add** card shows how many of that size this layout uses, and out of how many you own (`9/6` when you need more).
- **Room map:** click a shelf to open it. Drag a bin onto the map to send it to that shelf, or hover there to open the shelf. Sending something away (by a drop or with "Move to…") keeps you where you are; the message that says where it went has a **Go there** button.
- **Holding area:** the bar along the bottom, for things that are off the shelves while you rearrange.
- **Permanent IDs:** every bin is `B-001`, `B-002`… and every custom item `I-001`… The ID stays with it wherever it moves and is never used again, so it can be written on the bin. It shows next to the location code (`U2-T1-C3-L2`), which says where the thing is now: columns are numbered from the left, and two that start at the same place from front to back. Setup › Placement rules can hide the IDs.
- **Search:** find any label, contents or ID (`/` or Ctrl/⌘+K). A result that stands back from the front edge says how far back ("Unit 1 › Tier 3 · 6″ back").
- **Keyboard:** the single-key shortcuts (`R`, `B`, `F`, `V`, `A`, `/`, the arrows, Delete, `+` `−` `0`, `[` `]`) work wherever the focus is, also straight after a click on a button, except while you are typing in a field (text, number, search, a text area, a dropdown) and while a menu is open. The arrow keys stay with a control that moves by them, such as the in | cm switch.
- **Naming:** a bin you add (a click on an **Add** card, or a drop) is selected, but nothing takes the focus: the keys work on it at once, so `B` straight after adding pushes the new bin back. `Enter` puts the cursor in the name of what is selected, with the name selected, as renaming does in a file manager; a double-click on a bin or item does the same. With a whole stack selected, `Enter` selects its top bin or item and names that (a stack has no name of its own). `Enter` on a button you reached with `Tab` still presses that button; on one you clicked, it names the selection. The name box says so: "Name this bin… (Enter)".
- **Undo / redo:** up to 150 steps. Deleting says what went, with an **Undo** button. Undoing a change on another shelf takes you to that shelf.
- **Light and dark themes:** follows the system setting, or set one yourself.
- **Exports:**
  - PNG, SVG, or print / PDF (one page per unit plus a summary).
  - Plain text, or CSV for Excel / Sheets. Both say how far back from the front edge each thing stands: the text after its place along the shelf ("C2 @ 0" from left, 10" back"), the CSV in its last column, *From front*. So does the printed table; the room map draws a thing behind another pale, and its shelf's description says how many stand behind others.
  - A full backup, a single layout as a file, and import of either: see [Backups](#backups).

## Backups

**Export → Backup & import** has all of it.

- **Download full backup** saves every layout, your bins (Custom bins, how many of each size you own, colours chosen for built-in sizes), your saved custom items and your preferences (theme, inches or centimetres, the shelf in view, whether the plan is shown, which built-in lines Add shows and which are folded) in one file, `shelfvis-backup-YYYY-MM-DD.json`. The same tab says when the last full backup was, and whether the browser has agreed to keep the data or may clear it when space runs low.
- **Download this layout** saves the layout you are in, with the bin sizes it uses and the saved custom items, so the file opens in a browser that has never seen those sizes. It does not count as a backup.
- **Import** takes either kind of file and shows what is in it before anything changes.
  - A single layout becomes a new layout, or replaces the one you are in. Sizes it brings that are not here yet are added to Custom bins.
  - A full backup can be **added to what you have**: its layouts arrive as new ones (a name that is taken gets "(imported)"), its bin sizes and saved custom items are merged in, and your preferences stay as they are. A size you already have is not added twice. Where the file and the browser both say how many of a size you own, the larger number is kept.
  - Or it can **replace everything**: ShelfVis first downloads a full backup of what is here now (`shelfvis-before-import-…json`), then swaps in the file's layouts, bins, saved items and preferences.
  - Layouts in the file that cannot be read are listed by name, and nothing is imported until you agree to leave them out. A file that cannot be read at all changes nothing.
- **A backup from before there was a choice of unit** has none in it: importing it leaves the unit as you have it.
- **Older files still import**: full backups of any earlier version (version 1 is from before bin sizes were built in) and single layouts of any version. A layout from before stacks could be turned or mixed (layout version 3 and earlier) opens as it was: the same bins, IDs, places and order, stacking only identical bins. A layout from before things could stand behind one another (layout version 5 and earlier) keeps every column, thing, ID, label, place and order: every column stands at the front edge, each thing is turned as its stack was, and smaller things may go on larger ones. A layout from before copies followed their saved item (layout version 4 and earlier) keeps every item, ID, place and order; an item that is exactly like a saved item (same name, size and colour) becomes a copy of it, and one that matches with width and depth changed over becomes a copy standing turned, taking the room it took. Everything else stays an item of its own. A file's copies are pointed at your saved items: an entry the file brings that you already have is yours, a new one is added. A file written by a newer version of ShelfVis is refused with a message to reload. See the next section for what happens to their sizes.
- **The reminder.** When something has changed since the last full backup and that backup is more than 7 days old (or there has never been one), a small "Last backup 9 days ago" note appears beside Export with a **Download backup** button. Closing it hides it for 3 days. It never shows in the visit in which you did the setup.

## Layouts and files from before sizes were built in

Until layout version 3, every layout carried its own list of bin sizes. When ShelfVis opens such data, from the browser or from a file:

- The seven sizes a room started with (XL, L, MW, MT, M, S, XS) become the built-in ReadySpace sizes. Six of them had rounded numbers and now have the maker's: L, MW, MT, M, S and XS (only XL is unchanged).
- Any other size goes to Custom bins, unless it is exactly a built-in size. A size several layouts had in common is there once.
- Where layouts disagreed about how many of a size you own, the larger number is kept.
- No bin is moved or deleted, and every bin keeps its ID and its place. Because some sizes grew, a shelf may show less free space, or things that no longer fit: those are listed under **Problems**.

The first time this happens to the data in a browser, a message at the top says so (which sizes changed, what went to Custom, how many new problems) until you press **Got it**. For a file, the import preview says it before anything changes.

Before the browser's data is rewritten, the text as it was is kept, once, under `shelfvis.v1.before-v3`. **Download data from before** in that message gives it as a full backup file (backup version 1, with your Custom library), which Export → Backup & import can read. Importing it goes through the same steps again, so it is a copy to keep, not a way back to the old numbers. Later format upgrades do the same without a message, under the version the data is brought up to: what versions 3 to 5 saved is kept under `shelfvis.v1.before-v6` before the first load rewrites it as version 6 (a browser that was upgraded earlier also still has `shelfvis.v1.before-v4` or `shelfvis.v1.before-v5`). Layouts are version 6 (a column is one list of things, bins and items mixed, with its distance from the front edge; a bin may say nothing goes on top of it, which a layout without it simply does not say) and full backups version 5 (Custom bins carry "Flat top", saved items "Nothing goes on top of it").

## Screen sizes

The layout is made for a laptop, 1280 to 1440 px wide, and has room to spare on anything larger.

- The panel for the selected bin opens over the right edge of the shelf and closes when nothing is selected. Opening it never changes the size of the drawing: the shelf slides, if it has to, so that what you selected stays in view.
- In a window narrower than 1280 px the left rail (room map, problems, bins to add, saved custom items) folds away behind the button at the left of the top bar, and the shelf takes the full width.
- There is no phone layout. On a phone (a touch screen whose shorter side is under 600 px) a notice at the top of the setup and of the app says so: ShelfVis is made for a laptop or desktop screen, dragging and the shelf view are hard to use on a phone, and what is saved there stays in that phone's browser. **Continue anyway** puts it away for good. Tablets and computers never see it.

## Develop

Requires Node 20.19+.

```bash
npm install
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app with hot reload. |
| `npm run typecheck` | Type-check the app and the tests. |
| `npm run lint` | Lint with Oxlint (React, hooks, TypeScript and import rules, including the ones that need types), then look for unused files, exports and dependencies with knip. |
| `npm test` | Unit tests (Vitest) for the model and the store. |
| `npm run e2e` | Browser tests (Playwright): builds the app, serves it and drives it in Chromium. |
| `npm run build` | Type-check, then build to `dist`. |

### Linting

- Rules are in `.oxlintrc.json`. Each rule that is switched off has its reason next to it.
- The project is on TypeScript 7, which ESLint's TypeScript plugin cannot load, so linting uses Oxlint. Its type-aware rules come from the `oxlint-tsgolint` package.
- To silence one line, say why: `// oxlint-disable-next-line <rule> -- <reason>`. A directive that silences nothing is itself reported.

### Browser tests

One-time setup, to download the Chromium that Playwright drives:

```bash
npx playwright install chromium
```

Then:

```bash
npm run e2e
```

- The specs are in `e2e/`. They cover the setup, the everyday paths, bin sizes (built-in, Custom bins, older data), backups and the reminder, the exports, turning things and mixed stacks (with the two lines of lidded boxes and data from before them), the rail (`rail.spec.ts`), copies of saved items (`copies.spec.ts`), the layout rules (text size, nothing rescaling the drawing), and one test for each bug fixed so far.
- Each run makes its own build in `dist-e2e` and serves it on port 4317, so it does not disturb `npm run dev` or `npm run preview`.
- Run one file or one test with `npm run e2e -- regressions` or `npm run e2e -- -g "two tabs"`.
- To use a Chromium that is already on the machine instead of downloading one, set `PW_CHROMIUM_PATH` to its executable. It is used for Chromium only.
- `npm run e2e` runs Chromium only. The same tests run in Firefox and WebKit (Safari's engine) too: download those once with `npx playwright install firefox webkit`, then run `npx playwright test --project=firefox` or `--project=webkit`. (`npm run e2e -- --project=firefox` would run Chromium as well.)

### Continuous integration

`.github/workflows/test.yml` runs on every push and pull request, on GitHub's Ubuntu runners with Node 22:

- **checks:** `npm ci`, then `npx tsc --noEmit`, `npx vitest run`, `npm run lint` and `npm run build`.
- **e2e:** one job each for Chromium, Firefox and WebKit. Each installs its browser with `npx playwright install --with-deps`, then runs `npx playwright test --project=<browser> --trace off`. One browser failing does not stop the other two. On CI a failed test is run once more (`retries: 1`; locally there are no retries): a test that passes only on that second run counts as *flaky*, and Playwright's GitHub reporter marks it on the run's page with its file and line. A flaky test is a bug in that test, to be fixed, not left to the retry. When a job fails, what the failed tests left (`test-results/`) is kept as an artifact of the run, named after the browser, for 14 days.

## Deploy to Vercel

The app is fully static (no server, no API, no environment variables).

1. Push this repo to GitHub.
2. In Vercel, choose **Add New → Project** and import the repo.
3. Vercel detects **Vite** on its own: build command `npm run build`, output directory `dist`. Leave the defaults and deploy.

The app has no client-side routes, so no `vercel.json` rewrite is needed.

## Caveats

- **The checks are only as good as your measurements.** Use outside dimensions, including rims and lips.
- **Data lives in one browser profile.** Clearing site data deletes it, and so can a browser that is short of space. The setup asks the browser to keep the data, and Export says whether it agreed, but that is a request, not a guarantee: Safari can still clear script-written storage for a site you haven't visited in 7 days. A backup file is the real protection.
- **Preset sizes are the makers' numbers.** Shelving presets are the nominal width and depth on the box, and the built-in bin sizes are published outside dimensions. Measure yours where a fit is tight; if a bin differs, copy it to Custom bins and correct the copy.
- **Bin sizes are not part of Undo.** Undo and redo cover a layout; sizes belong to all layouts. Deleting a size offers its own Undo, and a size change that would stop bins from fitting asks first.
- **Depth is straight back.** A thing stands square to the front edge, at one distance from it; nothing is angled. Whether you can reach a box in the back row past the one in front of it is yours to judge: the app only checks that both fit.
- **Weight is not looked at.** A stack is checked for size and height, not for whether the thing at the bottom can carry the rest.
- **Safari is tested through its engine, not itself.** The WebKit tests run Playwright's Linux build of WebKit. Fonts, scrolling and the trackpad on a Mac can behave differently, and the tests have not been run in Safari on a Mac.

## Not affiliated

ShelfVis is an independent tool, not affiliated with or endorsed by any of the makers named in it. Brand and product names (ReadySpace, AkroBins, IKEA SAMLA, Sterilite) belong to their owners. Sizes come from the makers’ published specifications; measure before you buy.
