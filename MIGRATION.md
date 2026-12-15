# WEB DASHERS integration guide

## Running the game

For a loopback-only preview with the companion, use `npm ci` and `npm run preview`, open [the local preview](http://127.0.0.1:3000) and choose **Settings → Geode → Connect**. Press Ctrl+C in the terminal to stop both services.

### Running the client separately

Use a recent Node.js release with npm. Run `npm ci` followed by `npm start` at the repository root. Open [localhost on port 3000](http://localhost:3000) in an up-to-date browser. Use an HTTP server for modules, workers and game assets. The Pages workflow deploys the static client on pushes to main. The companion runs separately on the player's computer.

| In the game | What to do |
| --- | --- |
| Create → My Levels | Choose New, Import, or Find. Drop a single file here, on Search or in the paused editor. Review the layout preview, object count and warnings before importing. |
| My Levels → View | Edit the name and description. Use the wrench to set creator metadata, revision, collection and thumbnail. Make an independent copy with Duplicate. Export offers the original file when available. |
| Editor | Use Find to filter by object or category, then select a result in the build grid. The Items tab appears for custom definitions. Select in Edit mode and open Fields to inspect properties and edit supported fields. Save and Play reloads trigger changes. Pause → Export saves first. |
| Search | Enter a name or level ID. Use filters and page arrows, or open Featured. Click a creator with a public account ID to refresh their profile. My Levels searches local collections. |
| Settings → Account | View the local player and look up public GD statistics by account ID. Pin a profile to refresh public data on opening Account. Clear saved ID removes the bookmark. |
| Creator | Scores, Gauntlets, Lists and Map Packs request public game data. Versus is a two-player game on one device. The Map, Quests, Paths and garage rewards use local progress. Quests refresh at midnight UTC. |
| Music | Use the music button on the main menu or pause the editor. Enter a game-approved Newgrounds song ID, choose Look up and Download. Preview saved songs here, or select Use song from the editor. Connect the companion if the browser cannot reach the service. |
| Geode | Browse Installed, Featured, Download and Recent. Drop a package or choose Custom load. Hotload watches a compatible web pack for the current session. Native downloads require desktop Geode. See [examples](SDK.md#custom-load-and-hotloading). |
| Settings → Graphics | Super Unload releases unused art and audio after a level. Free memory also clears cached responses from the menu. Toggle particles and the monitor. It samples Phaser FPS, frame time, page loading time, the last GD request, texture count and JS heap when available. |
| Settings → Packs | Add items or install, review and disable JSON packs. See the [developer guide](SDK.md). |

### Local saves

Existing My Levels entries remain readable. Saving moves large level payloads to IndexedDB in `WebDashersProjects` and keeps the list and settings in localStorage. On browsers supporting IndexedDB enumeration, **My Levels → Find → Previous local projects** can import earlier project files on the same origin. A different browser profile, host or port has separate storage. Export files before clearing site data. Thumbnails and collections are local library information.

### Optional local companion

In a second terminal, run `npm run companion`. The Windows default is `I:/Steam/steamapps/common/Geometry Dash`. To use another library, set `GD_HOME` or run `npm run companion -- "D:/Games/Geometry Dash"`. Run `npm run companion -- --check` to scan once without serving. Leave the companion running for browser requests.

Choose **Settings → Geode → Connect** and allow access to the local network if the browser requests it. This opts into scanning when the panel opens and routing supported public GD queries through the loopback service. Use Disconnect to forget this preference and Ctrl+C to stop the service. The browser can also import explicitly selected `.geode` packages and `mod.json` files.

The companion reads root manifests, optional web packs and small logos from packages in `geode/mods`. Package presence does not establish that a mod is enabled or loaded. Check declared Windows targets, required dependencies and simple semantic versions in the panel. Exported settings are JSON drafts based on manifest defaults. The companion never executes a mod, installs packages, reads player saves or writes game files. If Geode is absent, the public relay can still run.

### File and gameplay compatibility

The reader checks content before choosing a decoder. It accepts a single GD XML dictionary, an XML plist, UTF-8 level strings, gzip bytes, standard and URL-safe Base64-compressed data, and v1 `.wd` projects. GMD export writes XML. GDLVL export writes compressed, Base64-encoded short-key XML. Export reopens and compares decoded records before download. Original file returns the original bytes. XML formatting and compression can change on conversion. Unknown XML nodes and repeated object fields are retained, but editor normalization can reorder records. For namespaced objects use `.wd` to keep definitions.

Limits are 32 MiB per file or inflated layer, 300,000 records and 1 MiB per record. ZIP/GMD2, binary plists, save databases, ambiguous dictionaries and unsupported project schemas are rejected. Decoding, validation, spatial sorting and compression use workers. The editor builds large levels over multiple frames. XML parsing, texture creation, previews and individual edits still use the main thread. Device memory and browser storage quotas matter.

The compatibility target uses game family 22 and binary 51. A game family alone cannot identify a patch release. The existing Phaser runtime handles its supported objects and triggers, including zoom, time warp and [additional trigger handlers](SDK.md#register-an-item). Zoom uses linear interpolation between 0.25× and 4×. Preserving a property is separate from playing its effect. Unknown objects, shaders, camera effects, platformer behavior and physics may differ from desktop GD. A browser round trip cannot confirm desktop acceptance.

### Public services and accounts

Search, ID lookup, downloads, daily and weekly data, creators and profiles depend on the upstream service. The browser can encounter CORS restrictions or unavailable relays. Public queries can go to the configured third-party proxy when the direct route or local companion is unavailable. Use the optional companion to query the game server from Node. Audio uses separate sources. The client deduplicates in-flight requests, keeps up to 12 recent responses and can keep 24 public search pages in Cache Storage for labeled fallback. A static deployment cannot run Node.

WEB DASHERS retains its local profile. Public GD IDs, profile bookmarks and file credits do not verify a signed-in player. No authorized GD sign-in provider is configured. Private account linking, verified ownership, uploading and cloud save synchronization are unavailable. The client does not request GD passwords.

The file and protocol mappings use community documentation for [client level keys](https://boomlings.dev/resources/client/level), [level strings](https://boomlings.dev/resources/client/level-components/level-string), [server fields](https://boomlings.dev/resources/server/level), [search](https://boomlings.dev/endpoints/levels/getGJLevels21), [downloads](https://boomlings.dev/endpoints/levels/downloadGJLevel22) and [public profiles](https://boomlings.dev/endpoints/users/getGJUserInfo20). See also [Geode configuration](https://github.com/geode-sdk/docs/blob/main/mods/configuring.md) and [GDShare](https://github.com/HJfod/GDShare).

### Tests

Run `npm test` with Microsoft Edge installed or point `CHROME_PATH` at a Chromium executable. The default suite runs browser, module and Phaser workflow tests. Set optional environment variables before launching the suite.

- `GMD_SAMPLE` holds semicolon-separated paths to real samples. `MOD_SAMPLE` points to a mod.json for the archive test.
- `GD_HOME` enables the local companion test. Stop any running companion first so the test can use port 21909. `LIVE_GD=1` adds public service assertions. Network failures can fail this test.
- `STRESS=1` checks the browser timer and samples JS heap during 30 repeated decodes. `EDITOR_SAMPLE=assets/levels/56199846.txt` measures time and timer ticks while opening a large level. `WD_PREVIEW=1` saves snapshots in the system temporary folder.

External fixtures used during development were [gmdkit's example](https://github.com/UHDanke/gmdkit/blob/HEAD/data/gmd/offline/example_level.gmd), [GD Randomizer](https://github.com/Ekp14-dev/Geometry-dash-level-gdlvl), [Dark Conviction](https://github.com/daviddominic-lgtm/gdlvls) and [GDShare's manifest](https://github.com/HJfod/GDShare/blob/HEAD/mod.json). Supply local copies for the optional tests.
