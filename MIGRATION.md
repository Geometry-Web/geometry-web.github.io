# WEB DASHERS integration guide

## Play online

Open [Geometry Web](https://geometry-web.github.io/) in a modern browser. The game and browser mods run directly from the published site.

| In the game | What to do |
| --- | --- |
| Create → My Levels | Choose New, Import, or Find. Drop a single file here, on Search or in the paused editor. Review the layout preview, object count and warnings before importing. |
| My Levels → View | Edit the name and description. Use the wrench to set creator metadata, revision, collection and thumbnail. Make an independent copy with Duplicate. Export offers the original file when available. |
| Editor | Open View to control the grid, guides and ground colors. Build → Custom saves selected arrangements for reuse in this browser. Items holds registered definitions. In Edit, select an object and choose Edit Object for its properties. Save and Play reloads trigger changes. Pause → Export saves first. |
| Search | Enter a name or level ID. Use filters and page arrows, or open Featured. Click a creator with a public account ID to refresh their profile. My Levels searches local collections. |
| Settings → Account | View the local player and look up public GD statistics by account ID. Pin a profile to refresh public data on opening Account. Clear saved ID removes the bookmark. |
| Play → The Tower | Move one card past Dash or two cards left from Stereo Madness, past Coming Soon. Open the blue portal, then the wooden door. From bottom to top the doors lead to The Tower, The Sewers, The Cellar and The Secret Hollow. Use ↑/↓ and Enter to choose a floor, or tap a door. W, A and D also work as Up, Left and Right. The face at the lower right opens the Secret Room. Its 30 permanent codes award local rewards once per browser profile. The information button shows progress and the Tower music picker. Back or Escape returns one screen at a time. |
| Creator → Paths | Choose one of ten badges to see its rewards and activate a path. Each 100 newly earned stars and moons adds a rank up to 10. This browser tracks progress independently of a desktop account. |
| Creator → Vault of Secrets | The lock in the upper right opens at 50 diamonds. |
| Creator → Treasure Room | Each 500 mana orbs earned from completed levels adds one Demon Key. The door opens after five keys earned. Entry is free. This build supports a subset of one-key chests with the rewards shown before opening. |
| Creator | Scores, Gauntlets, Lists and Map Packs request public game data. Quests, Paths and garage rewards use local progress. Quests refresh at midnight UTC. |
| Music | Use the music button on the main menu or pause the editor. Enter a game-approved Newgrounds song ID, choose Look up and Download. Preview saved songs here, or select Use song from the editor. |
| Geode | Browse Installed, Featured, Download and Recent. Drop a package or choose Custom load. Hotload watches a compatible web pack for the current session. Native downloads require desktop Geode. See [examples](SDK.md#custom-load-and-hotloading). |
| Settings → Graphics | Super Unload releases unused art and audio after a level. Free memory also clears cached responses from the menu. Toggle particles and the monitor. It samples Phaser FPS, frame time, page loading time, the last GD request, texture count and JS heap when available. |
| Settings → Packs | Add items or install, review and disable JSON packs. See the [developer guide](SDK.md). |

### Local saves

Existing My Levels entries remain readable. Saving moves large level payloads to IndexedDB in `WebDashersProjects` and keeps the list and settings in localStorage. On browsers supporting IndexedDB enumeration, **My Levels → Find → Previous local projects** can import earlier project files on the same origin. A different browser profile, host or port has separate storage. Export files before clearing site data. Thumbnails and collections are local library information.

### Geode

Installed starts empty. **Browser mods** offers web versions of Rainbow Icon, Better Editor Trail and the Unlisted Objects secret coin. Choose **Install** and review permissions. **Featured**, **Download** and **Recent** read the live Geode index. Downloaded Windows binaries run in desktop Geometry Dash.

Drop a DLL or .geode package on the menu to detect a compatible web version. Select **DLL → Web** to save an importable JSON file. The gold blocks button opens the same converter and Custom load. See [the SDK](SDK.md#dll-to-web) for supported inputs and limitations.

### File and gameplay compatibility

The reader checks content before choosing a decoder. It accepts a single GD XML dictionary, an XML plist, UTF-8 level strings, gzip bytes, standard and URL-safe Base64-compressed data, and v1 `.wd` projects. GMD export writes XML. GDLVL export writes compressed, Base64-encoded short-key XML. Export reopens and compares decoded records before download. Original file returns the original bytes. XML formatting and compression can change on conversion. Unknown XML nodes and repeated object fields are retained, but editor normalization can reorder records. For namespaced objects use `.wd` to keep definitions.

Limits are 32 MiB per file or inflated layer, 300,000 records and 1 MiB per record. ZIP/GMD2, binary plists, save databases, ambiguous dictionaries and unsupported project schemas are rejected. Decoding, validation, spatial sorting and compression use workers. The editor builds large levels over multiple frames. XML parsing, texture creation, previews and individual edits still use the main thread. Device memory and browser storage quotas matter.

Browser mod manifests accept GD 2.209, 2.2091 and the wildcard. This does not establish native binary compatibility. The level compatibility target uses game family 22 and binary 51. A game family alone cannot identify a patch release. The existing Phaser runtime handles its supported objects and triggers, including zoom, time warp and [additional trigger handlers](SDK.md#register-an-item). Zoom supports easing between 0.25× and 4×. Preserving a property is separate from playing its effect. Unknown objects, shaders, camera effects, platformer behavior and physics may differ from desktop GD. A browser round trip cannot confirm desktop acceptance.

### Trigger coverage

The player routes triggers through the position, touch and spawn scheduler. Added effects include ordered spawns, item persistence, common jump and landing events, state blocks, force fields, advanced follow, keyframes, Area and Enter effects, sound and particle playback, gradients and WebGL effects. Guides in the editor draw [BPM lines](https://uhdanke.github.io/gd_docs/triggers/audio/bpm_guide). Use Edit Object to attach audio or a middleground image by ID where needed. Files stay in this browser.

[Trigger descriptions](https://geometrydash.wiki.gg/wiki/Triggers) and [field mappings](https://github.com/g-js-api/G.js/blob/main/tutorials/Object%20Properties.md) inform this implementation. Gameplay rotation and offset (2900 and 2901) support signed travel, vertical motion and channel switches. Area and Enter effects adjust visuals. Keyframes also move colliders. Event filtering, follow modes, UI positioning, particle simulation, gradient geometry and audio processing have partial support.

Trigger 2904 selects a layer range. On WebGL the sprite renderer applies grayscale, sepia, invert, hue and RGB adjustments (2919–2923) to the selected sprites. Geometry Web maps the range using the [layer order](https://uhdanke.github.io/gd_docs/editor/colors_layers/rendering_order) and [Z layer values](https://github.com/geode-sdk/bindings/blob/main/bindings/include/Geode/Enums.hpp). Slots 1–2 select the background and middleground, 3–7 the back layers, 8 the player, 9–12 the front layers, 13 the ground and 14 the level UI. The game HUD stays separate. Particle systems, custom pipelines and layer-specific spatial passes such as blur are outside this path. Canvas mode skips restricted filters.

Practice checkpoints save the secondary player's horizontal position and the synchronized song clock. Levels with Arrow timelines also retain pending Spawn actions and the state of disabled groups. A saved public search page can supply level metadata by ID after a reload. Offline play still needs the level file.

### Public services and accounts

Levels use the public game server. If the browser blocks the request or the service is down, the game tries the last validated response and then the [server snapshot](assets/data/gd-pages.json) on GitHub Pages. Saved results are labeled. Pages can serve these files without a separate backend. Song lookups have their own fallback services.

The shipped snapshot contains **metadata**. It covers 65 Map Packs, 30 Top Lists, 50 Gauntlets and 433 distinct levels. Coverage of the levels inside a collection varies. Cache Storage can retain 48 public browse responses and eight successful positive-ID level downloads per browser. A saved listing alone cannot start a level. Timed levels, public profiles and scores require live access.

Refresh from a checkout with `node tools/cache-gd-pages.mjs`. It makes read-only public form requests with curl, saving progress in an ignored partial file. Use `--resume` to continue an interrupted refresh. Only a finished snapshot replaces the last one. Review the data and run the tests before publishing.

WEB DASHERS retains its local profile. Public GD IDs, profile bookmarks and file credits do not verify a signed-in player. No authorized GD sign-in provider is configured. Private account linking, verified ownership, uploading and cloud save synchronization are unavailable. The client does not request GD passwords.

The file and protocol mappings use community documentation for [client level keys](https://boomlings.dev/resources/client/level), [level strings](https://boomlings.dev/resources/client/level-components/level-string), [server fields](https://boomlings.dev/resources/server/level), [search](https://boomlings.dev/endpoints/levels/getGJLevels21), [downloads](https://boomlings.dev/endpoints/levels/downloadGJLevel22) and [public profiles](https://boomlings.dev/endpoints/users/getGJUserInfo20). See also [Geode configuration](https://github.com/geode-sdk/docs/blob/main/mods/configuring.md) and [GDShare](https://github.com/HJfod/GDShare).

### Tests

Run `npm test` with Microsoft Edge installed or point `CHROME_PATH` at a Chromium executable. The default suite runs browser, module and Phaser workflow tests. Set optional environment variables before launching the suite.

- Set `TOWER_TEST=1` to exercise movement and returning to the selector in all four Tower levels.
- `GMD_SAMPLE` holds semicolon-separated paths to real samples. `MOD_SAMPLE` points to a mod.json for the archive test.
- `LIVE_GD=1` adds public service assertions. Network failures can fail this test.
- `STRESS=1` checks the browser timer and samples JS heap during 30 repeated decodes. `EDITOR_SAMPLE=assets/levels/56199846.txt` measures time and timer ticks while opening a large level. `WD_PREVIEW=1` saves snapshots in the system temporary folder.

External fixtures used during development were [gmdkit's example](https://github.com/UHDanke/gmdkit/blob/HEAD/data/gmd/offline/example_level.gmd), [GD Randomizer](https://github.com/Ekp14-dev/Geometry-dash-level-gdlvl), [Dark Conviction](https://github.com/daviddominic-lgtm/gdlvls) and [GDShare's manifest](https://github.com/HJfod/GDShare/blob/HEAD/mod.json). Supply local copies for the optional tests.
