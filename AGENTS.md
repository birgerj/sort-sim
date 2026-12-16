# AGENTS.md — working on Sort sim

Read this before changing code. README.md describes the hall and the controls.

## Ground rules

- **No brand or product names anywhere** (scene textures, signs, code
  comments, docs, commit messages). Signs use generic words: Scanning,
  Sorting, Monitoring, Computing, Robot sorting, Parking, Manual sorting.
- **Two looks, one scene.** Day is clean production: light hall, black
  outlines, flat illustration colours, projectors only throw their working
  beam, people work. Night is a secret party: dark hall, bloom, fog, laser
  show from the projectors, robot underglow, moving heads, dancing workers.
  Every new object needs a day *and* a night appearance (see "Theme").
- **Everything on the beat.** Motion is timed in beats (`bt`, continuous),
  not seconds. Belts move `BEAT_M` = 2 m per beat; loop positions where
  things happen (inducts, diverts, chutes) are even metres so they land on
  beats. New moving things should do one move per beat, or a whole number
  of beats per move.
- **Projectors** hang above chute ends and roller belts only — never above
  the robots' boxes.
- Day palette (keep to it; add colours in the same flat style): see `DAY` in
  `src/scene/sorter.ts` — light greys, teal `#2fa58f` (sorter, cages),
  orange `#f2a51a` (scan tunnels), purple `#6b3fd1` (monitoring), magenta
  `#d6339a` (computing), yellow `#f2c200` (safety, workers), red `#e2231a`
  (column feet, sprinklers), ink `#1d1d1f` outlines, blue `#1755fe` accents.
- Verify visually: `npm run build && npm run shots -- <dept ids>` and look at
  the PNGs, by day and by night. Typecheck and tests must pass.
- Write in plain English; comments explain *why* and *what it represents*.

## File map

| File | What |
|---|---|
| `src/main.ts` | Wires scene + music + HUD; URL parameters; frame loop; time of day (`tod` 0 day … 1 night); dynamic resolution (`DynRes`, see Rendering). Exposes `window.sortsim` for the console and the screenshot script. |
| `src/ui/walk.ts` | Walk mode input and on-screen controls: keys (WASD, E/Q up and down), mouse look, touch stick (left), look (right), Up/Down buttons, Walk/Fly switch and height; `Sorter.walkInput`, `walkAlt`, `walkTo`. Height `alt` above eye level; 0 is walking. |
| `src/ui/deptIcons.ts` | Go to: department groups and order (`DEPT_GROUPS`; keys 1–9, 0 follow it via `orderDepts`) and an icon per department (Lucide, ISC). A new stop with `dept` set lands in a group More until it is added here. |
| `src/ui/hud.ts`, `src/ui/style.css` | Start screen, caption, the dock (tabs Go to / Camera / Hub / Night / More, each with a panel that slides up above it; one layout for phones and desktops), keys, auto-hide with a mouse, settings in localStorage (`sortsim.settings`). |
| `src/audio/composer.ts` | The song as data: seeded, pure, testable. D minor, 32-bar form (intro / groove / breakdown), four styles by `mood`: ambient, deep, house, acid techno (the acid line from the written `ACID_PATTERNS` and `ACID_FILLS`, a small step notation). |
| `src/audio/drums.ts` | The kick and snare as short samples, made once at start in an `OfflineAudioContext` (no files): kicks `round` / `punch` / `tight`, snares `classic` / `crisp` / `snappy`; music.ts uses punch and crisp (the old synths until they are ready). |
| `src/audio/music.ts` | WebAudio synths and the clock; the tempo can change bar by bar (`setTempo`, 60–160 BPM, `bars` map), and the composer's mood follows it. The clock runs without sound too. `frame()` returns beats, drum envelopes, chord colours and the notes that just sounded (latency-compensated). |
| `src/ui/info.ts`, `src/ui/productInfo.ts` | Demo build only: product-info card at tour stops (`STOP_INFO` by `Poi.name`). Sets `Sorter.dwellFor` so the tour only visits stops with a card and stays its reading time; `tourStop()`, `holdTour()`, `nextStop()` drive its progress bar, pause and Next. Only with `?pv=true` (or `?pv=1`) in the address: without it there are no cards, no setting and the tour keeps its own pace; with it, setting in More and `?info=0\|1`. The cards name the vendor's products: they are on `main` only behind `?pv=true`; keep them out of everything else (signs, textures, the rest of the docs). |
| `src/shifts/colours.ts` | Ten Shifts: one colour per city (`CITY_COLOURS`, `cityHex`), for the planner and the cards and for the hall's parcel bands and cage boards. `src/ui/shifts/style.css` sets the same values as `--sh-city-0…15`. |
| `src/sim/shiftSchedule.ts` | Ten Shifts: a `Timeline` turned into what the hall shows (`buildSchedule`): per block a `Stint` (door, parcels per step shared over a city's open doors by their pace, truck status), robot cities (what loads without an open door), events; `doorAt(schedule, door, minute)`, `robotsAt`, `bufferAt`; and the plan's parcels: `arrivedAt`, `parcelFactor` (one parcel in the hall for 1 or a fixed few), `inHall`. Pure, tested in `tests/shiftsDirector.test.ts`. |
| `src/scene/director.ts` | `createDirector(scene)`: the hall plays a shift of the planning game (the `Director` of `src/shifts/contract.ts`). The timeline is the truth; the hall shows it with the plan's own parcels (a band in the city's colour): in as the level says, down the chute of an open dock only as far as the timeline has loaded, to robot stations, into the buffer rack as full as `timeline.buffer`. Doors, people (1 or 2 per dock, a little brisker than the free simulation: about 100 and 200 an hour of hall time), cage boards (city and colour), door screens (a city only on a door with an open block), trailer swaps (the real truck cycle), fleet size. Camera: automatic overview of the open docks with cuts to events, `focusCity`, looking around by hand (drag, two-finger drag, pinch or wheel on the canvas: `Sorter.shiftLook`), the closing shot inside the hall (`finale`, timed in hall beats). Works through the scene's shift hooks: `Sorter.shift` (`ShiftHooks`; null = the free simulation, and every change in the scene is behind it), `shiftReset`, `shiftPlace`, `shiftSend`, `shiftStore`, `shiftRetrieve`, `shiftBuffer`, `shiftView`; `Docks.setDirected` / `directDock` / `closeOut`; `Trucks.direct` / `want` / `swap` / `say` / `freeze`; `Fleet.limit` / `retask`; `RobotFloor.near` / `shiftBoards`; `BreakCrew.hold`; `FaultCrew.recall`. |
| `scripts/directorShots.mjs` | Headless screenshots of played levels with the director's own camera (default levels 1 and 10, desktop and phone size), with checks of `onDone`, a second `enter`, `skip`, the camera calls and the hall after `exit`. |
| `src/scene/types.ts` | `SceneInput` (what the scene gets every frame) and control types. |
| `src/scene/sorter.ts` | The `Sorter` scene: renderer, post-processing, hall, infeed, loop, chutes, store and lift, parcels, club (night), day scenery, camera and tour. Owns the kit (`box`, `std`, `put`, `inkify`, `person`, `sign`) that the other scene modules use. |
| `src/scene/floor.ts` | `RobotFloor`: pickup stations, boxes on pallets, robots, flow projectors (all of them, including over the dock belts), manual sort table, floor details. |
| `src/scene/docks.ts` | `Docks`: north dock doors, six roll cages per dock (one postcode range each), a picker (`plan`) and a loader (chats with the loaders of 1–2 neighbouring docks when idle by day, `chat`/`chatMid`; `planLoad`: `pushJob` into the truck, or `stageJob` to a waiting place by the door when there is no truck, `loadStaged` later; `fetchEmpty` from the stack by the door; spare frames in `spares`, also for the cages standing in the trailer, `inTrailer`: in sight with their parcels until the door is down) per dock, and a helper per two doors (`helpers`, chats with the loaders, pushes cages wherever there is work; `planLoad(d, w)`). At cleardown the picker helps push too (`planLoad(d, w, true)`). A worker plans jobs as steps of whole beats: sort a parcel, push a full cage into the trailer, at cleardown push all cages in, pull empty cages out of a new truck. Day and night alike; idle at night they dance. Also `buildDockDoor`. |
| `src/sim/kpi.ts` | `Kpi`: hub figures counted as things happen, sampled every 5 minutes of hub time; departures; `csv()`. The scene owns one (`scene.kpi`), hub time is `scene.hubTime()`. |
| `src/sim/countries.ts` | The nine countries: 40 towns each (inhabitants, postcode ranges), surnames, first names, streets, postcode format (`pcDigits`, `pcText`); `COUNTRY` is chosen at load (settings, `?country=`, browser language). `nl.ts` holds the Dutch data. Tested. |
| `src/sim/staff.ts` | `Staff`: everyone with a job in the hall (pickers, loaders, technician, manual sorter, forklift drivers) gets a name from the chosen country (`staffName`; women's names for long hair or a ponytail, `Human.hairStyle`), and their shift is counted in hub minutes as working or waiting (`tick`, each owner's `busy`). `Sorter.hireStaff` registers them; tap one for their card, Figures lists them all. Tested. |
| `src/sim/addresses.ts` | Made-up recipients for the labels, written per country (`line1`, `line2`). |
| `src/sim/postcodes.ts` | The 36 destinations of the chosen country with their postcode ranges (north doors shared out by volume with `planDoors` → `DOORS_PER_CITY`, `DOCK_CITY`; the next 20 south); `split` into cage/box ranges; `randomPostcode(rnd, south)` (the sorter asks about 20% south, less while the pickup tables fill up). |
| `src/scene/labels.ts` | `Labels`: many signs with different text in one draw call (canvas atlas + instanced planes): cage boards, door screens, projected postcodes. Each atlas layout needs its own shader cache key. |
| `src/scene/batch.ts` | `Batcher`: models are built from proxy objects; one `InstancedMesh` per geometry+material, matrices copied every frame (`kit.batch`) and sent to the graphics card only where they changed (a still batch is not sent; the baked shadow counts every batch as moving); remembers which parts have ever moved (`flips`, `onlyStill`, for the baked shade). Robots, forklifts, cages and trailers use it (people are skinned meshes, see `people.ts`). |
| `src/scene/merge.ts` | `StaticMerge`: merges the hall's fixed single meshes (per parent, material, flags, 24 m patch) after the build, keeps the originals and takes a group apart again when one of them turns out to move or hide (see Quality / Static merging). |
| `src/scene/trucks.ts` | `Trucks`: a trailer behind every dock door, and a screen above it. Full (2 cages / 4 boxes) or by hand (`cleardown`) → cleardown (amber lamp flashes; waits while `hold()` says the workers are still loading: always while someone is in the trailer or pushing a cage in, up to `WAIT_CAGES` beats for cages still to go; cage slots are not drawn, the docks show the real cages) → door down → truck leaves → new empty truck → door up. |
| `src/scene/manualSort.ts` | `ManualSort`: robots tip envelopes into a hopper west of row 2; a roller belt takes them to the table; a worker puts them in pigeonholes and empties full ones into the crates. Day only, few parcels. |
| `src/scene/boxYard.ts` | `BoxYard`: south dock doors and the forklifts that swap full boxes. Keyframes of whole beats. |
| `src/scene/forklift.ts` | Forklift with driver (forks point to local +z); parts merged per material. |
| `src/scene/people.ts` | `buildHuman`: jointed people (`pelvis`; hips `legL/R`, knees `kneeL/R`, ankles `footL/R`; waist `torso`, lower back `chest`, neck `head`; shoulders `armL/R`, elbows `foreL/R`, wrists `handL/R`; `eyes`/`mouth` on the head, scaled to blink and talk, `m.talk`; a ponytail `tail`): workers with hi-vis vest, gloves and radio, bare-headed (no hard hats in a sorting hall; `helmet` is left unset); staff with cap, short sleeves and badge; suits; three hair styles. Drawn at three levels by distance (`THREE.LOD`, `LOD_DIST`: fine < 6 m, coarse, far > 20 m), each two `SkinnedMesh`es on one skeleton: the body under the clothes (`bodySdf.ts`, shared by everyone of a build: 3 widths × 3 bellies; the fine level is built in spare moments after load) with clothes chosen per pixel by its material (`clothesMaterial`: trousers, belt, shirt, vest with bands, armholes and a V-neck, sleeves, gloves or cuffs, skin above the collar), and the gear (head, face, hair, hands, safety shoes, cap, badge, tie, radio...), rigid on its joints, colours per vertex, shared material with the face atlas. Flat parts on the body (badge, buttons, tie, buckle, pockets) are laid on its surface (`bodySurfaceZ`). The skeleton is bound with the arms out by REST_SPREAD (the resting pose), so the arms are built clear of the body; the root is then scaled to the person's height. The head is one sculpted surface (`sculptHead`) with a cell of the face atlas (`faceAtlas`: 15 faces); hair is a shell over the skull (`hairShell`), flat under a helmet, cap or hat; the helmet is a hard hat (`helmetGeometry`: ribs, peak, rim, headband). Segments per level in `LEVELS`. Tested in `tests/people.test.ts`. |
| `src/scene/clips.ts` | Animation clips from a CC0 library (`public/anims/ual.glb`, built by `tools/mockWorker.mjs`) carried over to our joints at load (`loadClips`: each joint takes its partner bone's world-space turn from rest; their arms first turned to our rest spread; their right drives our left). `poseClip(h, clip, phase, legs)` samples one (`legs` < 1 shortens the stride towards the walking speed), then `settleFace` instead of `settle`. Used for walking by the day walkers (`life.ts`) and on trips (`trips.ts`, not on stairs); `?clips=0` goes back to the generated gait. |
| `src/scene/bodySdf.ts` | The body under the clothes: torso (pelvis, seat, belly, ribcage, chest, armpit folds, back muscles, neck), legs to the ankle and arms to the wrist as distance-field shapes blended per part (`bodyField`), limbs joining the torso only near their joint; turned into a mesh by surface nets on a grid with dense rings at the joints and wide ones along the long parts (`bendStep`), at `BODY_LEVELS` (12.5, 32, 40 mm). Skin weights from a soft minimum over each bone's shapes; the torso follows a limb only near its joint. |
| `src/scene/bakedBodies.ts` | The coarse and far bodies, made at build time (`vite.config.ts` plugin `bakedBodies`) into `bodies.bin` (about 0.9 MB; normals, colours and weights as bytes) and read at start (`loadBakedBodies`). The fine level is made in the browser after load (`startLaterWork`), as are the fine gear meshes. Tested. |
| `src/scene/motion.ts` | How people move: `gait` (feet placed, not swung: each stands still on the floor while the body passes over it, then swings forward on an arc, heel to toe; legs by IK; hips rise and fall smoothly, held below what the legs can reach; one step per beat, stride from the speed; `inPlace` for dancing), `crouch` and `reach` (two-bone IK for legs and arms), `sit`, and `settle` last each frame (pelvis, breathing, weight shift, ponytail spring, feet flat, blinking, talking). Tested in `tests/motion.test.ts`. |
| `src/scene/post.ts` | The frame's passes: `SceneRenderPass` (the scene render, MSAA when `samples` > 0), `AoPass` (GTAO at half size, multiplied in place), `InkPass` (screen-space outlines; `merged`: only its normals, the lines are drawn by `FinishPass`), `FinishPass` (ink lines, the Day colour finish `grade`, tone mapping and sRGB in one pass); `toonify`/`TOON` (flat day shading), blob texture. |
| `src/scene/dynRes.ts` | `DynRes`: dynamic resolution, pure (fed frame times by `main.ts`). Tested. |
| `src/scene/screens.ts` | Live canvases: dashboard, wall KPI boards, clocks (real time). Fed by `HubStats` from the scene. The control room's video wall (`updateMap`) remembers where it drew scanners, chutes, dock doors, robots and scanner panels; `hitMap` says what is under a pixel, and `Sorter.tapWall` (from the HUD's tap) flies there (a `goSpot` to the hidden `spot` stop) or follows the robot. |
| `src/scene/life.ts` | Walkers (day), ride-on scrubber, charging station, exit signs, extinguishers, first aid, walkways (`addWalkway` round the loop, `addFloorPath` straight; tape always, the worn coating only in Day via the Sorter's `realOnly`), a coffee machine, floor zone names. |
| `src/sim/faults.ts` | `FaultPlan`: dock chute faults without drawing (kinds and display text in `FAULT_TEXT`; `tick(bt)` starts random ones, `trigger`, `repairing`, `repaired`, `only` for the chutes the technician can reach). Random numbers come from outside (seeded runs). Tested. |
| `src/scene/faults.ts` | `FaultCrew`: the technician (a `Human`), his stand-up scooter, toolbox and workbench under the maintenance platform. Tasks of whole beats (walk, ride, repair, bench); rides along the corridor inside the north straight, under the loop beside the chute (east of its belt, or west of the chute where tables are in the way: `Sorter.buildCrew` finds the gap), works on the photo eye on the belt's rail. While a chute is down `Sorter.room()` gives 0, towers flash red (`updateTowers`), the pillar display shows the fault (`updateFaultShows`), the video wall marks it; `onRepaired` flashes green. `Sorter.fault(chute?)` (Hub button), `?faults=0`. Go to → Technician is the `technician` POI (chase camera; behind his shoulder while he stands still; `skip` keeps it off the fly tour while he idles). |
| `src/scene/inbound.ts` | `Inbound`: the inbound wing's ten trucks (state machine open → closing → leaving → away → arriving → opening), the load of each: real parcels stacked on the trailer floor when its door opens (`Sorter.loadTruck`, mode `'stack'`, columns from the back; `Inbound.take` gives the top of the front-most column), the telescopes (three sections following the front of the load), and one or two unloaders per truck (`crewSize`) whose hands follow the parcel they carry; they are staff (role `unloader`, `Inbound.people`/`busy`, hired in `Sorter.hireStaff`). The Sorter owns the wing's walls (`buildWing`, per look), the collectors and lanes (`WING`, `INBOUND_DOORS`, `LANE_DOORS`, `LANE_MERGE`, `COLL_Z`), and the parcels' way: `feed()` takes a parcel off the stack (`Inbound.take`) on a `'feed'` path to its lane's start, spaced per lane and at a human pace per unloader (`UNLOAD_PER_HOUR`); `pathEnd` puts it on the lane (`toLane`). `inHall()` keeps cameras and walking inside the L-shaped hall. |
| `src/scene/canteen.ts` | `Canteen`: the office (two desks, planners typing) and the canteen (furniture, lockers, seated people that talk), first-floor rooms outside the hall against the west wall by the loop's west end (`CANTEEN` in sorter.ts: `office`/`canteen` z ranges). `canteenOpenings` gives the windows and doors that `westWall()` cuts in the west wall; the boxes stop short of the wall (coplanar faces flicker). The balcony (`balcony`) hangs on the wall on brackets (the baler and bins stand below) and the stair goes down north (`canteenStairFoot`; the Christmas garland leaves that stretch free, `westGap`). The walkway inside the loop (green coating, black/yellow taped edges) is `Life.addWalkway`. |
| `src/scene/trips.ts` | `Trip`: a walk along a polyline with heights (stairs too), `walkOn` puts a person on it (gait, arms, settle). |
| `src/scene/breaks.ts` | `BreakCrew`: by day the dock crew takes turns: `SPARES` people sit on their break in the canteen (`Canteen.seats`, `stairUp`, `toSeat`, `sitAt`); a rested one walks down over the walkways to a picker or loader, a word, then `Docks.swapBody` hands the job to their body (the Worker keeps its job state, the Human parts are swapped) and the old body walks up to a free seat; the staff cards' place and busy go with the body (`Sorter` wires `swap`); spares are hired as staff in `hireStaff`; every `SHIFT_EVERY` beats a shift change (up to the lockers, down to the docks). A rota on the west wall by the stair (canvas) shows who is on their break, until when, the next break and shift change. Walks advance by the beats since the last frame (`bt`), not `dt`. The planners in the office (`Canteen.desks`) get up to look out of the window, and the second now and then walks a round over the loop's walkway (`setHallRound`). |
| `src/scene/relabel.ts` | `Relabel`: the no-read station at the end of the no-read chute (`NOREAD`, s 30, north straight; `REJECT` at the south-east bend stays the chute to manual sorting for too big and round too often): roller table, label printer, a worker (staff) who takes each one, prints and sticks on a new label, walks the walkways to the east infeed and puts it on the lane before its buffer (`Sorter.buildRelabel`'s `onPlace`: waits for room, skips the lane's scanner). Parcel mode `'relabel'`. |
| `src/scene/crowd.ts` | Night crowd inside the loop (instanced body parts, a few draw calls for 520 dancers) on an LED tile floor. |
| `src/ui/walk.ts` | Walk-mode input: keyboard, mouse drag, touch stick and look; feeds `Sorter.walkInput`. |
| `src/shifts/trophies.ts`, `src/sim/season.ts` | `TROPHIES`: one kind of Christmas decoration per level of the planning game (lights, wreaths, canes, garlands, stars, forklifts, trees, gifts, market, snow), earned with that level's badge. `season.ts` holds the Christmas switch (`XMAS`, `setXmas`) and the earned trophies (`setTrophies(levels)`); `shows(id)` says whether a kind is in sight (Christmas on, or its trophy earned) and `onDecor` tells when that may have changed. Tested in `tests/trophies.test.ts`. |
| `src/scene/xmas.ts` | Christmas decorations, one `Xmas` per kind in an `XmasSet` so each comes and goes on its own (`shows` / `onDecor` from `src/sim/season.ts`): trees, garlands, light strings, wreaths, candy canes, stars, snowflakes, market. Hats and Father Christmas in `people.ts`/`life.ts`, forklift lights in `forklift.ts`, gift parcels (`gift`, `ribbonMesh`) in `sorter.ts`, bells in `music.ts`, countdown in `screens.ts`. |
| `src/scene/antics.ts` | `ANTICS`: short acts any person can play on top of their own animation (wave, bow, cartwheel, facepalm, stretch, near-stumble, air guitar, phone call, selfie, high five, peek, sip of coffee...). `pre()` at the start of the frame gives back the owner's pose, `post(bt)` after all owners blends the act over it, so owners never notice; props (phones, cups) are batched and hang in a hidden group until a hand takes one. `RIGS` (people.ts) maps a person's root to its joints. |
| `src/scene/eggs.ts` | `Eggs`: the hidden jokes that are not owned elsewhere (the cat, the runaway parcel, the break-area person, the peeker) and what a tap does to a person, robot, forklift, the cat, the coffee machine or the DJ. Its `sounds` go through `takeSounds`. The others live with their owners: the thrower, dancer, Mexican wave, stretch, stumble, air guitar and facepalm in `docks.ts`; errands (coffee, chasing the runaway parcel), high fives and the scrubber's heart in `life.ts`; robot pirouettes and sulks in `floor.ts`; the conga in `crowd.ts`; the DJ's boost in `party.ts`; the rubber duck (parcel shape 3) and seasick parcels in `sorter.ts`. README lists them all. |
| `src/scene/nightFx.ts` | What the night shows (`NightFx`): parcel glow 0…1 and a switch per party effect, presets Party / Calm / Dark. `Sorter.setNightFx` applies it; the HUD's Night effects panel (only shown while the night look is on) edits and stores it. |
| `src/scene/roof.ts` | `Roof`: 18 flat skylights (curb, level glass, glazing bars) in two rows at z ±20, one in every other bay between the roof beams; both ceilings have holes for them (`ceilingWithLights`). Above them a sky dome that follows the camera: light blue with drifting flat clouds by day, stars and grey clouds at night (`uDay`). In Day the clouds hang at a finite height (`parallax`, `CLOUD_H`) and are the same field whose shadows dim the roof lights (`cloudOver` in sunlight.ts); `skyAt` also centres the dome on a light probe while it takes its pictures. |
| `src/scene/party.ts` | Night party: DJ booth on the maintenance platform inside the loop's west end (`PLATFORM_X`), laser fans, mirror-ball floor spots, confetti on the drop. |
| `src/scene/groundAo.ts` | The baked shade round what stands on the floor, in Day (`bakeGroundAo`, `groundAo`). |
| `src/scene/realLight.ts` | The realistic day's light, all gated by `REAL`: the hall's own reflection picture (`HallProbe`: a cube camera at the hall's centre, 5 m up, with people, parcels, trays, vehicles and glowing things hidden by `Sorter.probeHide`; PMREM'd into `scene.environment`, taken a few frames after Day comes on and again every 30 s one face a frame, once on low), box-projected onto the main hall's box (`PROBE`) with a gain to keep the exposure; specular anti-aliasing (Kaplanyan and Toksvig) and height fog (`HAZE`), both in `hallLight` (on every `std()`/themed material and the hall's surfaces); the floor's finish (`floorFinish`: a `MeshPhysicalMaterial` clear coat, dull where the floor is rough, each 6 m slab a random turn/mirror/choice of the tile's four slabs to hide the repeat, wet patches, the planar mirror on high); the wet map (`WetMap`: the scrubber's trail and fixed puddles drawn as a floor-plan picture, the trail drying from its rim, `Life.trailDry`); dust in the light shafts (`dustMotes`, one `Points` draw, drifting on the music's bars). Wired in `Sorter.buildRealHall` and `Sorter.realFrame`. |
| `src/scene/realDay.ts` | The realistic day look ("Day"): generated worn-concrete floor (`realFloorMaps`), world-space grime that never tiles (`grime`), a generated daylight environment (`dayEnvironment`), daylight shafts under the roof lights (`lightShafts`, one draw call; they lean with the moving sun and dim under a cloud: `ShaftSun`, fed from `SUN`), wheel marks (`wheelTracks`), paint wear (`wear`, `REAL`). (Its colour finish is `FinishPass.grade` in `post.ts`.) Built in `Sorter.buildRealHall`. |
| (racks) | `Sorter.buildRacks`: six 42U server racks against the west wall; fronts drawn by `rackFront` (servers with drive bays, switches, patch panels, blanks, empty slots), a pull-out console with the live dash screen, blinking status LEDs in one instanced mesh (`blinkRacks`, only near the camera). |
| `src/scene/stackLights.ts` | `StackLights`: three-colour signal towers in the hub plan's code (`chuteFill`: off empty, green filling, amber over 60 % or truck in cleardown, red full; disco at night), one on each chute's pillar above its display and one on a post at the end of each dock chute and robot station chute. All towers: two draw calls. Driven by `Sorter.updateTowers`. |
| `src/scene/textures.ts` | Generated, cached textures: cardboard, pallet wood, wire mesh, sectional door, checker plate, hi-vis, day floor and wall cladding, brushed steel. |
| `src/sim/robotFleet.ts` | Robot routing without drawing: grid, one-way lanes, BFS, reservations, detours. `FLOOR` sets the robot floor size. Tested. |
| `src/sim/rng.ts` | Seeded random numbers. |
| `mock-people.html`, `src/mock/people.ts` | Trial, not linked from the hall: a modelled worker (Quaternius, CC0) at three levels of detail with clips (walk on the beat, carry = walk legs + pick-up arms, pick up, push, dance, talk); clothes per pixel from the bind pose. Built by `tools/mockWorker.mjs` into `public/mock/` (left out of the offline cache). |
| `src/scene/proportions.ts` | `BODY`: the people's proportions (shoulders and neckline `lift`, the trapezius `slope`, head scale `head` from a lower neck joint `drop`, set after binding; hands `hand`), measured against a modelled human of the same height. |
| `src/scene/sunlight.ts` | The Day sun: `sunHour` (the sun's hour from hub minutes: a swing 8:45 → 16:15 and back, about 6 minutes of watching at 120 BPM; `?sun=<hour>` or `sortsim.scene.setSun(hour)` pins it), `sunAt` (direction over a plausible path, colour temperature `kelvin`: warm low, about 5500 K high; strength), `cloudOver` (the sky's cloud field, CPU copy, at each roof light), the shared uniforms `SUN`, `sunlit(m)` (every `std()`/themed material and the Day hall's surfaces: the key light dimmed by the cloud over the roof light it came through, outside the hall held near its old strength (`uOutside`: trailers' roofs move and are not in the baked shadow), and the probes' bounce light), and the soft sun shadow (a penumbra that grows with the caster's height, patched into three's PCF-soft filter, on only when `shadow.radius` > 1.5, which only the baked mode sets: `SOFT_SUN_RADIUS`). |
| `src/scene/probes.ts` | `ProbeBaker`: baked bounce light in Day. A grid of probes (6 m, at 1.2 and 5 m, inside the hall) each draws six 16 px pictures of the hall (what stands still and is big: `PROBE_LAYER`, set by `Sorter.markProbeLayer`) with the light from all round turned down (`SUN.uAmb`), boils them down to L2 spherical harmonics (irradiance), fills probes outside the hall or blocked from their neighbours, and keeps them in a 3D half-float texture (x, z, two heights). Materials (`sunlit`) multiply the hall's light from all round (hemisphere and environment) by the ratio of their spot's probes to the hall's average (`SUN.uGiRef`), so exposure stays as it was. The bake is spread over frames (1.5 ms a frame, 3 on high; `Sorter.bakeProbes`), reads each strip of pictures back a frame later (`collect`), runs again when the sun has moved 8°, and fades in over the old one. `?gi=0` leaves it out; `sortsim.scene.bakeLightNow()` finishes a bake at once (screenshots); the console logs each bake's timing. |
| `src/scene/sunShadows.ts` | `MoverShadows`: in Day (baked shadow), what moves (everything with `blobUnder`) throws a long soft shadow away from the sun where it stands in a sun patch; the patch is the mask (per pixel, like `sunDim`), so a shadow ends where the patch ends. One instanced draw call. |
| `scripts/shots.mjs` | Headless screenshots per department, day and night. `SHOTS_EXTRA` (more address parameters, e.g. `&sun=9`), `SHOTS_TAG` (file name suffix), `SHOTS_PORT`, `SHOTS_EVAL` (run in the page before the shot, e.g. `sortsim.scene.bakeLightNow()`). |
| `scripts/measure.mjs` | Headless measurement per department and look: draw calls and triangles per render pass, triangles by distance and by size on screen, which groups own the small ones, update time. `npm run build && node scripts/measure.mjs [dept ...]` (`MEASURE_LOOKS`, `MEASURE_QUALITY`, `MEASURE_FRAMES`); writes `measure/<quality>.json`. |

## Two clocks

- `bt`: the music's beats. Robots, workers, forklifts, the lift and shuttles,
  lights and the camera run on it.
  During a played shift `bt` can run a whole number of times as fast as the music (4, 8, 16:
  `ShiftHooks.warp`; 0 is a pause): the whole hall speeds up and still moves on beats. `mbt` is
  the music's own beat, which the night's lights and dancers keep to. A shift minute is four
  hall beats, and the shift clock is counted in them.
- `ct`: the conveyor clock, `bt × speed` (`BELT_SPEEDS` 0.5, 1, 2, 4; set by
  `setBeltSpeed`). Lanes, the loop, trays, chutes and dock belts are timed in
  it, so all `Parcel.t0/t1/tIn/divertAt` in `path` and `loop` mode are `ct`
  values. `onConveyorBeat` spawns parcels per conveyor beat. Speeds are
  powers of two so diverts still land on 8th/16th notes.

## How a parcel travels

`Parcel.mode` in `sorter.ts` says who moves it:

`path` (along a `Path`: `pathKind` lane → loop, chute, dock belt, intake, back)
→ `loop` (on a tray) → divert into a chute → `path` (chute) → then one of:

- dock chute → `path` (`pathKind: 'dock'`, the roller belt) → `dock` (owned
  by `Docks`: queue, worker) → `held` in its cage (it keeps its shape and
  colour and rides along) → the cage goes into the trailer and the parcel
  leaves with the truck. Dock belts fill up over their whole length (`dockFree`: a parcel is only tipped when it fits; at the chute foot it waits until the belt start is clear; the end queue in `Docks` has no count limit and slides forward as the worker takes parcels; when a belt is full its chute lamp flashes red and parcels for it recirculate or go to the buffer store; the dock projector shows the roll cage number of the first three waiting parcels, `writeDockCodes`) and bank parcels up nose to tail by length
  (`limit`, `Docks.depth`), as do pickup tables and the infeed hold points;
- station chute → `table` (queue at a pickup station) → `robot` (rides a
  robot; `dropAt` tips it into the box) → `held` in the box → a forklift takes
  the box into a truck (`RobotFloor.onEmptied`); small envelopes (by day, west stations) go to the
  manual drop instead → `manual` (owned by `ManualSort`);
- during a played shift a parcel has a `city` (and its band) and, on the loop, is `spare` until
  the director sends it down a chute (`shiftSend`, or straight away as it comes onto the loop:
  `ShiftHooks.route`) or into the rack (`shiftStore`); a full or closed end makes it spare again.
- destination full (`room()`): the parcel stays on its tray and goes round
  the loop again (`laps`).
- store: `path` (intake) → `queue` → `carriage` (lift) → `shuttle` → `fixed`
  (in the rack) → back out via `tween`/`carriage` → `path` (`back`) → loop.

`pathEnd()` hands parcels from one stage to the next. Parcels are drawn as
one `InstancedMesh` (`writeParcels`), with an inverted-hull outline by day.

## Layout constants (sorter.ts, top)

- Loop: rounded rectangle, `LOOP_LEN` 352 m (`LOOP_ZH` 8.5), `LOOP_R` corner radius,
  `LOOP_ZH` half depth, `LX` start x of the north straight. `loopAt(s)` gives
  position and direction; `s` runs east along the north side. Section
  starts are in the comment above `INDUCT`.
- `CHUTES`: 20 dock chutes (s 38…152) and 20 station chutes (s 178…292), 6 m
  apart; their x positions are as before (`LX` −54 moved the start of the
  loop west). Infeeds: `INDUCT` (four join points on the north straight, from
  the outside, s 10, 14, 18, 22; lanes come in through the north wall, x set by
  `LANE_OUT`; `LANE_PHASE` lands lanes 1 and 3 half a beat
  later so they fill the odd trays; one parcel per lane per beat; `LANE_Z`;
  the last stretch is level at `LANE_TOP`, just above the trays' lips, made of short
  induction belts (dark gaps), and ends mitred square to the loop a hand's width from
  the trays: `extrude(..., cut)` slides whatever lies past a plane back onto it), `HOLD_S` (queue point), `LANE_QUEUE`. A lane parcel gets its tray only at the buffer, a few beats before the loop (`releaseLanes`: the first empty tray of its parity, one per lane per beat); until then its `t1` is `Infinity`.
  Pickup tables: `STATION_TABLE` (floor.ts) long, `STATION_CAP` parcels. `DOCK_X` = dock positions (straight north of each chute end).
- Hall: `WX`/`EX` west/east wall, `HZ` south wall, `NZ` north wall (further out: room at the docks; `HD` depth, `HZC` middle), `HH` height; `HCX`/`HW`
  centre and width.
- Store: `STORE_DX` puts the rack against the east wall (no aisle behind it).
  It is a buffer: `buffer(p)` when a chute is full (sets `p.buffered`),
  `requestRetrieve()` every bar calls the oldest back whose chute has room.
- Robot floor: `FLOOR` in `robotFleet.ts` (x0, z0, cell size, columns, rows).
  Boxes are in the last row (every other column). All parking is one block
  at the west end (`PARK_COLS` columns, rows 0, 2, 3, 6; columns 0 and 1 are
  the aisles in and out). The manual-sort drop is at the east end, the table
  east of it (`TABLE` in `floor.ts`). Run
  `npm test` after any change.
- South aisle: `AISLE_Z` in `boxYard.ts`; doors and forklift count there.

## Rendering

- **Ink outlines** are a screen effect (`InkPass` in `post.ts`): the scene is
  drawn once more with normals and depth, and edges are inked where normals
  turn or depth jumps. Day only. People get no lines: their meshes are on
  `INK_MASK_LAYER` with `userData.inkMask`, drawn in a second render with
  alpha 2, which the edge shader leaves alone (so nothing behind them draws
  lines over them either). Objects get no outline when they are lines,
  points, additive or see-through, or have `userData.noInk = true`; call
  `ink.refresh()` after adding objects at runtime. `inkify()` and
  `outline()` are now no-ops kept as hooks.
- **Toon shading** by day: `toonify(material)` rounds light to three steps;
  every `std()`/themed material has it; `TOON.value` follows the day amount.
  A material can take only part of it (`material.userData.toonK` 0…1, set
  before it first compiles; people use 0.45).
- **Contact shadows:** only under things that move: `blobUnder(object, w, d)` (moves with
  it). Fixed things have none (the old oval `blob` under tables and machines is gone): the baked
  shade and shadows ground them.
- **Quality** (`setQuality`, HUD, `?quality=`), three steps: `low` (phones:
  pixel ratio 1, `LOD_SCALE` 0.6, outlines on single meshes to 55 m), `normal`
  (1.5, LOD 1, outlines to 90 m), `high` (2, LOD 1.4, outlines everywhere,
  GTAO, sun shadows from `keyLight` in a ±40 m box that follows the camera, an
  additive mirror floor at night, a planar reflection in the floor's coat in Day). An old `ultra` (setting or link) reads as
  `high`. The ink pass scales its line width with the pixel ratio. Shadow
  casting is set once in `setupShadows()`: standard-material meshes, except
  single parts under 12 cm (they only receive).
- **Post-processing chain** (`post.ts`, set up in the Sorter's constructor,
  switched in `applyTheme`): scene (`SceneRenderPass`) → AO (high) → ink
  normals (Minimal) → bloom (night) → `FinishPass` (ink lines, Day grade, tone
  mapping, sRGB) → SMAA. The canvas has no antialias of its own (everything is
  drawn into the composer's buffers). Edge smoothing: on high, Day and Night
  use 4× MSAA on the scene render only (one multisampled buffer); the Minimal
  day uses SMAA (its ink lines come after the scene), not on low; Day below
  high keeps SMAA; Night below high has none. SMAA runs last, on the finished
  sRGB picture. GTAO works at half width and height (at pixel ratio 1.5 and
  up) and is multiplied straight into the picture (no copy).
- **Dynamic resolution** (`dynRes.ts`, `main.ts`; normal and high, never
  low; `?dynres=0` turns it off, and the screenshot and measuring scripts
  do): frame times are smoothed; over about 53 fps' worth the pixel ratio
  steps down (× 0.875, then × 0.75), after a while on time it tries a step
  up again (a failed try doubles the wait). Each change waits 1.5 s: a
  resize re-allocates every buffer.
- **Level of detail and culling** (measure with `scripts/measure.mjs`):
  people switch at `LOD_DIST` × `LOD_SCALE` (`setPeopleLod`; the far level
  has half-segment small parts); parcels beyond 22 m × `LOD_SCALE` are plain
  boxes/tubes without label or tape, and parcels out of view are not written
  at all (`writeParcels`); night dancers out of view are left out and those
  beyond 18 m × `LOD_SCALE` drawn plain (`Crowd.farParts`). Instanced meshes
  are not frustum-culled by three.js, so anything new and numerous should do
  the same: pack the visible instances to the front and set `count`.
- **Static merging** (`merge.ts`, `Sorter.mergeStatic` in `warmUp`): plain
  opaque meshes that no scene field points at are merged per parent,
  material, flags and 24 m floor patch. The originals are kept and checked
  once a second; if one is moved, hidden or given another material its group
  is taken apart again. Something you animate from a closure still works, but
  give it a field (or `userData` with an object in it) to keep it out.

## Theme (day / night)

- `std(color, rough, metal, day?)` makes a `MeshStandardMaterial` with a
  night colour and an optional day colour; `applyTheme()` lerps all of them.
- `put(obj, only?)` adds to the scene; with `only = 'day' | 'night'` (or
  `kit.only` set while building) the object shows in one look only.
- `inkify(mesh)` adds the black day outline (edges, day only).
- `outline(mesh, width)` adds a day outline for rounded shapes (an inverted
  hull pushed out along the normals); use it for capsules, spheres and
  rounded boxes, where `inkify` would miss the silhouette.
- `box(key, mat, x, y, z, sx, sy, sz)` adds a box to an instanced batch per
  key+material, flushed with `flushBoxes()`: use it for static clutter.
- Night effects can be switched off (`NightFx`): register a night-only object
  with a switch in `fxObjs`, or read `this.fx` where it is animated. Keep
  lights dimmed rather than hidden (a change in the number of lights
  recompiles every material).
- Night lights are `MeshBasicMaterial` with colours above 1 so bloom picks
  them up. By day, tone mapping is off and walls are flat basic materials.
- **Three looks:** Minimal (the drawn day above), Day (realistic) and Night.
  `setRealistic(true)` (HUD, `?look=real`, `settings.look`) keeps the day's
  objects and colours but drops toon steps and ink, turns on filmic tone
  mapping and a daylight environment, caps light day colours at a light grey
  (`realCol`), and swaps the flat hall surfaces (`flatOnly`) for lit ones
  (`realOnly`). Without the ink pass it draws about half the calls of
  Minimal. Colours: `REAL_PALETTE` maps the illustration palette to what the
  parts really are (galvanised and grey steel, dark enclosures, RAL blue,
  signal orange), for themed and single-colour `std()` materials alike.
  Shadows (`updateShadows`): Day on quality normal and up uses a **baked**
  sun shadow over the whole hall: drawn once, again every 30 s and whenever
  the moving sun (sunlight.ts) has turned `SUN_STEP` (patches creep a few
  centimetres at a time); what moves
  (found by watching every caster for 1.5 s: skinned, moved, or instance
  matrices updated) casts none and keeps its contact shadow (and a long sun
  shadow in a sun patch: sunShadows.ts). Its edges are soft (`SOFT_SUN_RADIUS`).
  While it is baked every lit mesh catches it (`sunReceivers`). Minimal and
  Night keep the **live** camera-following shadow on high and their fixed key
  light. See-through things that write no depth are hidden from the AO pass.
  The Day sun (`updateSun`, every frame): direction and colour from the hub
  clock, the key light at `DAY_SUN` (under the roof only the patches get it),
  per roof light the cloud over it (`SUN.uSkyDim`: patch and shaft dim as a
  cloud passes). Then the probes' bounce light (`bakeProbes`, probes.ts) on
  normal and up; low keeps the flat hemisphere and environment light.
- **Day details:** wheel marks where roll cages are pushed (`Docks.cagePaths`,
  following the loader's jobs) and where robots drive (`RobotFloor.trafficPaths`:
  a stand-in fleet runs 3,000 beats at load and counts every step; busier
  steps get darker marks), both `wheelTracks` in `realDay.ts`. Relief
  (normal maps generated from heights in `textures.ts`) is registered with
  `kit.realNormal(material, map)` and shows only in Day: wall cladding,
  roof deck, floor joints, checker plate, sectional doors, cartons, pallet
  wood, stretch film. `realMap(material, map)` swaps a material's picture in
  Day (the wrapped pallets show cartons through stretch film). Safety
  yellow (any themed material with day colour `0xf2c200`) and the red column
  feet get chipped paint and scrapes (`wear`, world space, gated by `REAL`);
  anything that moves sets `material.userData.noWear = true` (forklifts,
  robots). The sorter's trays are dark grey in Day, each worn its own way
  (`trayWear`: shade, streaks, scratches, dirt, worn patch, from `gl_InstanceID`,
  in tray space). Never name a GLSL variable `patch` (reserved).
  Belts are grey rubber in Day (`drawBelt(..., real)`) with specks, smears and
  dust (`beltWear`, in the belt texture's moving space).
  People in Day (`people.ts`, gated by `REAL`): cloth with soft creases and
  a little less saturation, skin with a sheen, reflective vest bands that
  catch the light, hi-vis slightly fluorescent; heads and gear less saturated
  (`realGear`). Printed signs, cage cards and door numbers take light like
  paper (`litPaper`: a fixed sun term, no lights in the shader); screens and
  lamps still glow.
  More in Day: supports and table legs in dark RAL blue (`kit.realColor`,
  `RAL_BLUE`), soft light pools under the LED fixtures (`lightPools`, one
  draw call), SMAA edge smoothing (MSAA on high), every parcel its own kraft shade with worn
  edges (`parcelWear`, seeded from its instance colour), dirty roof glass.
  A light vignette and warm/cool finish (`FinishPass.grade`) runs only in
  Day. The Day hall is built the first time Day is chosen.
  Day's light (`realLight.ts`): metal, trays and the floor reflect a picture of the hall itself
  (box projected, so reflections sit where the walls are), not a generic room; highlights are
  widened where the normal changes within a pixel (no sparkle on fine relief); a faint warm haze
  thickens towards the roof. The floor is sealed concrete with a clear coat; its picture is laid
  per slab in random turns so it does not repeat. The scrubber's heart is a wet patch in the
  floor itself (darker, glossy, drying from the edge; the drawn day keeps its flat sheen), and a
  few puddles stay in the north dock aisle. On quality high the coat also shows a planar
  reflection (`Sorter.buildDayMirror`: a Reflector at 0.4 × the screen that draws nothing itself,
  just below the floor's markings so they stay out, without people, signs and see-through
  things; about 300 more draw calls). Dust motes drift in the daylight shafts. Anything that
  moves and should not freeze into the hall's reflection picture: give it a contact shadow
  (`blobUnder`), dynamic instance matrices, or make it skinned or additive.
  Rounded edges: box faces get their edges rounded in the light (`bevel` in `realDay.ts`, on
  `std()` and themed materials, gated by `BEVEL`; radius 10 mm, `?bevel=<millimetres>` for
  another, `?bevel=0` to leave it out): the shading normal leans over near an edge, found from
  the face's 0…1 picture coordinates; no extra triangles, the outline stays square. Tubes,
  extrusions and walls are left alone; a material opts out with `userData.noBevel`.
  Baked shade (`?ao=0` leaves it out): a soft shade where things stand on the floor,
  along the walls and in corners (`groundAo.ts`): once what moves is known (the baked shadow's
  `movers`), two looks up from under the floor give the room above every spot; blurred, it is
  one picture of the floor plan that the floor, the walls and the lower 1.4 m of `std()` and
  themed materials read (`groundAo`, gated by `AO`). Nothing per frame; quality normal and up
  (it follows the baked shadow). An object opts out of the bake with `userData.noAo`.
  Machines drawn through the batcher are in it part by part: only parts that have never moved
  (`Batcher` keeps count), are not under something with `blobUnder` (robots, forklifts, cages,
  people) and stand inside the hall (`Batcher.onlyStill`). When a part that was in the picture
  moves for the first time, the shade is worked out once more without it (at most every 20 s).
- **Matrices:** `scene.matrixWorldAutoUpdate` is off; `Batcher.update()`
  walks the scene graph once per frame, just before `composer.render`.
  Anything posed later in a frame would be drawn a frame late.

## Next step: nicer, more detailed graphics

The scene is built so models can be upgraded one at a time without touching
the simulation:

- **Done so far (detail pass 1):** robots, forklifts (with driver),
  people, boxes on pallets, roll cages (wire mesh), dock doors (sectional
  doors, checker plate, seals, lights), day floor and wall cladding.
  Pass 2: belts (guide rails, drive motors, feet), loop (tilt trays with
  lips, drive units, cable tray), brushed chutes, scan tunnels (rounded
  shell, camera pods, light stack, vents), store rack (bracing, guards,
  cardboard cartons), lift (mast bracing, cable chain, mesh fence),
  projectors (finned housing, yoke, lens).
  Pass 3: framed signs, control room (`buildControlRoom`: window band,
  door, roof plant, railing), monitoring desk (three screens, chair),
  manual sort table (pigeonhole shelf, scale, printer, mat), trolleys
  (mesh sides, casters, handle), rounded parcels, day ceiling (LED
  fixtures, cable trays).
  Pass 4: screen-space ink, toon shading, contact shadows, quality levels
  (AO, sun shadows, mirror floor; the depth of field is gone again), projector pictures,
  scan lines, wall openings with trailers, walkers and vehicles, live
  screens, safety details, break area, parcel shapes (box, envelope,
  polybag, tube), night party, loop-ride camera.
  Ideas for later: merge robot and people meshes into instanced batches
  (draw calls), animated trailer arrivals, staff shift change at dusk,
  sound effects for the forklifts' horns on the beat.
- **Where each thing is built:** loop/belts/chutes `buildConveyors`, scan
  tunnels `tunnel()`, store and lift `buildStore`, parcels `buildParcels`,
  hall `buildHall` (night) and `buildDay` (day), people `person()`, signs
  `sign()`, robots `RobotFloor.buildRobots`, boxes `buildBins`, projectors
  `buildProjectors`, dock doors `buildDockDoor`, cages `Docks.buildCage`,
  workers `Docks.buildWorker`, forklifts `buildForklift`.
- **Animated models** keep their joints/groups (robot `top`, forklift
  `forks`, people: see `Human` in `people.ts`, box `g` + `fill`); people are
  posed with `motion.ts` (`gait` → `crouch`/`reach` → `settle`). A
  replacement model must expose the same handles.
- **Textures:** all textures are generated on canvases (`canvasTex`, `tex`).
  To add image textures, put them in `public/` and load with
  `TextureLoader`; keep them small (≤ 512 px, KTX2 if many).
- **GLTF models:** load with `GLTFLoader` into the same groups; use
  `InstancedMesh` for anything repeated (20 docks × 3 cages, 40 boxes, 20
  robots). Watch draw calls: every `inkify` mesh adds a line object.
- **Budget:** aim for 60 fps on a mid-range laptop at quality normal.
  Measured per frame (headless, `scripts/measure.mjs`, normal, after the LOD
  and merging pass): Minimal 780–2,200 draw calls (scene plus the ink pass's
  normal render) and 1.0–1.8 M triangles; Day and Night 400–1,250 calls and
  0.5–1.0 M triangles. High adds the shadow map (about 1,000 calls) and GTAO
  (one more scene render). Most triangles now sit in people and the batched
  machines; most calls in single meshes that move or have a material of
  their own. Check a change with `node scripts/measure.mjs` before and after.
- Keep the day look's flat colours with black outlines; detail comes from
  shape (bevels, ribs, rollers, bolts, labels), not from noise.

## Gotchas

- `CatmullRomCurve3` breaks on repeated points; `planTour` removes them.
- Tour stops (`Poi` in `sorter.ts`, built in `buildCamera`): `hover` says how the camera
  stays (orbit, still, arc, track), `pick` chooses what to look at before flying there
  (busiest dock, a working robot), `next` moves on while visiting, `when` keeps a stop to
  day or night (the fly tour skips it in the other look), `dwell` sets the beats on the tour.
- The first animation frame can have a negative dt; it is clamped.
- Parcels' `pos` is the base of the parcel, not its centre.
- `SceneInput.beats` can jump (tab hidden); the scene re-phases instead of
  replaying beats.
- The long walls are `ShapeGeometry` with holes at open doors; their UVs are
  in metres (textures use per-metre repeat and an offset).
- Toggling shadows (quality high) recompiles all materials once.
- Robots move one grid cell per beat in the fleet, but are drawn half a cell
  behind on Bezier curves through the cell edges (`RobotFloor.updateRobots`),
  so they drive continuously and round corners; they only ease when starting
  or stopping.
- `Reflector` renders the scene again: it exists only on high, at night (the additive mirror floor)
  and in Day (the floor coat's mirror, `buildDayMirror`, once a frame, for the main camera only).
- Above the roof (`updateAboveRoof`): meshes wholly above `HIGH_Y`, instances of fixed instanced meshes (`userData.static`: box batches, roof lights) above it and anything with `userData.hideAbove` are hidden; fog thins and the far plane grows with height. Stops with `free: true` (Top down) skip the in-hall camera clamps.
- Shader warm-up (`warmUp`) compiles for the composer's buffer and with the look
  already applied; compiling for the screen made every program twice.
- `gait`: a step is at most `MAX_STEP`; faster, it takes 2–4 steps per beat (never
  longer strides). Standing (speed 0), the feet stay flat on the floor. Tested.
