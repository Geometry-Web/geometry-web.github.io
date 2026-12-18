# WEB DASHERS editor API v1

Use **Settings → Packs → Install pack** with [example.json](assets/scripts/platform/example.json). For a single definition or an array of definitions, use **Add items**. Open the editor and select **Items**, or search by name, category or ID using **Find**. Choose an object from the build grid, place it, switch to Edit, select the object and open **Fields**. Save and reopen to verify instance properties.

## Register an item

Site code can call the following API after the integration module loads. A user-supplied pack contains JSON data only. It cannot run this JavaScript.

```js
if (window.WebDashers?.apiVersion === 1 && !WebDashers.getItem('garden:tile')) {
  WebDashers.registerItem({
    apiVersion: 1,
    id: 'garden:tile',
    name: 'Garden tile',
    category: 'Garden',
    color: '#58d467',
    properties: { solid: true, biome: 'meadow' }
  })
}
```

- `registerItem(definition)` validates a definition or array, persists it in browser storage and returns the first ID. `getItem(id)` returns a copy of the active definition or undefined. Duplicate registrations throw. IDs are stable, case-sensitive `namespace:item` strings. Each component uses letters, digits, underscore, dot or hyphen.
- `name` is required. `category` defaults to Custom. `color` takes an RGB hex string. `texture` or `sprite` can point to a PNG, JPEG (.jpg) or WebP under `assets/`. Set `icon` for a different grid image. Paths must be local and served by this build. Without an image the editor draws a colored initial. The runtime caches textures for the active level.
- `properties.solid` enables the built-in square collision type. Other items default to decoration. The editor stores a JSON copy of properties in each instance. Editing annotations does not change the registered collision or art.
- For a trigger, use `triggerId` with a supported adapter. IDs 901, 1007, 1049, 1268, 1913 and 1935 select Move, Alpha, Toggle, Spawn, Zoom and Timewarp. `fields` maps numeric GD property keys to initial scalar values. Reserve 1, 2 and 3 for identity and coordinates. Values cannot contain commas or semicolons. Example zoom settings are `"triggerId": 1913, "fields": { "371": 1.25, "10": 0.5 }`. The extended handlers cover static camera (1914), camera offset (1916), rotation (2015), grayscale, sepia, invert and hue (2919–2922), background and ground changes (3029 and 3030), and end (3600). See [the adapter list](assets/scripts/platform/extensions.mjs) and [effect fields](assets/scripts/platform/effects.mjs) for exact behavior. Filters affect the entire canvas and camera targeting samples the group position when triggered.

### Gameplay Arrow and channels

In the editor, select **Gameplay arrow** in the trigger palette. Rotate or flip the arrow to set its orientation. The tip points along the travel axis and the base points toward the ground. **Edit Object** also accepts the numeric directions below.

| Property | Meaning |
| --- | --- |
| 166 and 167 | Gravity and travel respectively. Use 1 for up, 2 for down, 3 for left or 4 for right. The axes must be perpendicular. |
| 170 | Incoming trigger channel. A new run starts on channel 0. |
| 171 and 173 | Turn on Change channel with 171 set to 1. Set 173 to the destination channel, defaulting to 0. |
| 172 | Channel only. Keep travel and gravity unchanged. |
| 169, 582 and 583 | Enable Edit velocity and set the X and Y modifiers for a change of axis. |
| 368, 584 and 585 | Instant offset, Override velocity and Don't slide. |

For a downward turn followed by a rightward exit, place a Gameplay Arrow (2900) with `166=4`, `167=2`, `171=1` and `173=1`. Place a second arrow lower down with `170=1`, `166=2`, `167=4`, `171=1` and `173=0`. The first fires at its X position. The second fires as the player descends past its Y position. Leave enough room to clear the player and obstacles.

Positional triggers run in travel order on the active channel. A switch catches up previously unfired actions behind the player on that channel. Touch interactions also accept channel 0 as a wildcard. Solids and hazards remain physical across channels unless marked No Touch. Spawn groups run when activated independently of the positional timeline.

### Packs and level files

The [sample pack](assets/scripts/platform/example.json) lists required metadata. Set `apiVersion` to 1, `gd` to `2.209`, `2.2091` or `*`, and `dependencies` to an array of required enabled pack IDs. The confirmation lists each requested permission. `items` adds item definitions, `labels` maps object IDs to Find labels, `theme` sets a hex accent for panel buttons, and `geode` attaches a note to the declared mod using `{ "id": "vendor.mod", "note": "Adds garden tiles" }`. Disable dependent packs before removing their dependencies. For menu colors and particles see [Sunset](assets/scripts/platform/sunset.webdashers.json).

The temporary numeric ID in Phaser only exists for rendering. The saved object stores the namespaced ID in field 1 and URI-encoded JSON properties in `kWD`. A `.wd` file is UTF-8 JSON with `webDashers: 1`, the XML level in `xml` and referenced definitions in `items`. Embedded definitions remain scoped to that project. A recipient needs matching local asset paths for custom images. Native exports are blocked for namespaced objects. Use a duplicate and remove or replace them before exporting GMD or GDLVL.

## Local level API

Use `window.WebDashers.levels` after the menu loads. The API shares My Levels storage. This example saves one editable project and verifies an exported copy.

```js
const levels = WebDashers.levels
const data = 'kA2,0,kA3,0;1,1,2,15,3,15;'
const entry = await levels.create({ name: 'First block', data, collection: 'Practice' })
levels.update(entry.id, { description: 'My first custom level' })
const xml = await levels.export(entry.id, 'gmd')
console.log((await levels.validate(xml)).objects)
```

- `list()` returns local summaries. `await get(id)` adds raw level text, metadata and embedded items.
- `validate(data)` and `create({ data, name, description, collection })` accept a string, Uint8Array, Blob or File. Validation returns object count, detected format, metadata and unknown fields. Only create saves a project. Opening My Levels refreshes the visible list.
- `update(id, changes)` changes the name, description or collection. Use the editor for geometry. `await export(id, kind)` returns text for wd (default), raw, gmd or gdlvl. Keep namespaced objects in wd files.
- `await WebDashers.music.lookup(id)` returns the game-approved Newgrounds track metadata. `await WebDashers.music.download(id, signal)` checks the MP3 and saves it to the browser song cache. The optional signal cancels a download.

## Custom load and hotloading

Save [Sunset](assets/scripts/platform/sunset.webdashers.json) locally. Open Geode from the menu, click the gold blocks button and choose **Hotload**, select the JSON file and approve the menu permission. Return to the menu, edit the background hex color in the file and save it. The visible tab checks for changes every 1.5 seconds. **Stop watching** ends the watch. Disable the pack to restore the previous colors. Reloading the page ends watches but keeps installed packs. Browsers without file handles can use **Custom load** again after edits.

A Geode package can supply a root `webdashers.json` or inline `mod.json.webdashers` with the same format. Use one source. ZIP members must use supported compression (store or deflate). JavaScript and native binaries in packages are never executed. Native mods require desktop Geode.

On a successful change, `webdashers:pack` fires with `{ id, version, enabled }` in `event.detail`. A changed ID, author, additional permissions or changed dependencies require review. Invalid updates retain the previous pack. Editor previews can update in place. Embedded project items take precedence and collision or trigger type changes require closing the editor.

## DLL to Web

The published site offers **DLL → Web** in Geode. Custom load and dropping files onto the main menu or Geode screen detect the same supported DLLs automatically. You can also install browser versions through **Browser mods** without selecting any files. No selected file is uploaded. The player approves pack permissions before installation.

- Use one Windows DLL named for the Geode mod ID. Optionally include a matching mod.json, logo.png and a webdashers.json or ID.webdashers.json in the same selection. The web pack ID must match the DLL basename or its geode.id must match. A developer can also bundle one UTF-8 JSON Windows RCDATA resource named WEBDASHERS or WEBGEODEMOD. Only a single web definition is accepted. The maximum JSON size is 512 KB.
- The converter reads the header and supported resource data. The matching web definition takes priority. If absent, the mod ID selects a known browser implementation. These versions support color cycling for saumondeluxe.rainbow_icon, an outlined input trail for nwo5.better_editor_trail, and the secret coin toggle for legowiifun.unlisted_objects_in_editor. They cover specific features. An ID match does not authenticate the desktop mod.
- **Save web mod** writes an importable .webdashers.json file. **Install web mod** adds it to Installed. An unsupported DLL requires an author-provided web implementation. There is no execution or machine-code translation of native DLLs.
- `await WebDashers.convertMod(files)` accepts a FileList or array of Files and returns `{ pack, source, arch, mode }` on success. It rejects unrecognized inputs. `WebDashers.getMod(id)` returns manifest, warnings and source for recognized imports or web adapters.

The Geode interface uses artwork from [Geode](https://github.com/geode-sdk/geode) 6.1.0 under the [Boost Software License](assets/geode/LICENSE.txt). The catalog loads from [the Geode index](https://api.geode-sdk.org/v1/mods).

## Read-only online levels

Use `WebDashers.online` for public data. The local project interface stays at `WebDashers.levels`.

```js
const api = WebDashers.online
const page = await api.search('Speed Racer', { page: 0 })
console.log(page.source, new Date(page.time), page.levels)
const { level } = await api.get(3543219)
console.log(level.name, level.creator, level.downloads)
```

Search accepts the [public query fields](https://boomlings.dev/endpoints/levels/getGJLevels21) including type and difficulty. Search pages are zero-based. The response includes levels, total, offset and size. Individual records expose the original fields and normalized metadata. Each response reports `source` (live, memory, cache or snapshot), `saved`, `time` in milliseconds since the Unix epoch and a message.

`await api.download(id)` returns the server's level payload in `data` and its metadata in `level`. Downloads require live access or a matching copy previously saved on the device. Missing results and unsupported offline queries reject the promise. The snapshot contains no level payloads.
