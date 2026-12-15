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

### Packs and level files

The [sample pack](assets/scripts/platform/example.json) lists required metadata. Set `apiVersion` to 1, `gd` to `2.209` or `*`, and `dependencies` to an array of required enabled pack IDs. The confirmation lists each requested permission. `items` adds item definitions, `labels` maps object IDs to Find labels, `theme` sets a hex accent for panel buttons, and `geode` attaches a note to the declared mod using `{ "id": "vendor.mod", "note": "Adds garden tiles" }`. Disable dependent packs before removing their dependencies. For menu colors and particles see [Sunset](assets/scripts/platform/sunset.webdashers.json).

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

Save [Sunset](assets/scripts/platform/sunset.webdashers.json) locally. Open Geode from the menu, choose **Hotload**, select the JSON file and approve the menu permission. Return to the menu, edit the background hex color in the file and save it. The visible tab checks for changes every 1.5 seconds. **Stop watching** ends the watch. Disable the pack to restore the previous colors. Reloading the page ends watches but keeps installed packs. Browsers without file handles can use **Custom load** again after edits.

A Geode package can supply a root `webdashers.json` or inline `mod.json.webdashers` with the same format. Use one source. ZIP members must use supported compression (store or deflate). The companion also supports **Hotload pack** for detected packages with a web definition. JavaScript and native binaries in packages are never executed. Native mods require desktop Geode.

On a successful change, `webdashers:pack` fires with `{ id, version, enabled }` in `event.detail`. A changed ID, author, additional permissions or changed dependencies require review. Invalid updates retain the previous pack. Editor previews can update in place. Embedded project items take precedence and collision or trigger type changes require closing the editor.

## Companion protocol v1

The optional [Node service](companion/server.mjs) binds to `127.0.0.1:21909`. Browser requests require the `X-Web-Dashers: 1` header and an allowed origin. Defaults allow the Geometry Web Pages site and localhost or 127.0.0.1 on port 3000. Requests use GET, omit credentials and reject redirects. See [setup](MIGRATION.md).

- `/v1/mods` returns `{ "protocol": 1, "mods": [...], "warnings": [...] }`. Each entry includes available public mod.json fields such as id, version, gd, developers, dependencies, settings and webdashers. The browser cannot request files by path.
- After detection the page dispatches `webdashers:mods` with an array of IDs in `event.detail`. `WebDashers.getMod(id)` returns a copy of `{ manifest, warnings, source }` or null. Source is `companion` or `import`. Read a specific adapter as follows.

```js
window.addEventListener('webdashers:mods', ({ detail }) => {
  if (detail.includes('garden.tools')) {
    const mod = WebDashers.getMod('garden.tools')
    console.log(mod.manifest.version, mod.warnings)
  }
})
```

- A compatible manifest may include a `webdashers` v1 pack. The Geode panel offers **Load web pack** before installation. For native packages whose schema excludes custom fields, distribute the JSON pack separately and include the `geode` permission and mapping.
- For supported bool, string, int and float manifest settings the user can export `{ "protocol": 1, "id": "garden.tools", "version": "v1.0.0", "settings": { "enabled": true } }`. A cooperating mod must explicitly import the file and validate its own ID, version and values. There is no automatic write to the native installation or native process connection.
- `/v1/gd/<endpoint>` forwards only allowlisted public fields for search, download, timed levels, song info, leaderboards, lists, map packs, gauntlets and public profile queries to the fixed GD server. The server supplies version parameters. Responses are text. This route takes no credentials or arbitrary URLs.

- `/v1/song?id=803223` streams up to 32 MiB from a validated Newgrounds MP3 URL returned by [the game song service](https://boomlings.dev/endpoints/songs/getGJSongInfo). The companion accepts an ID only.

The Geode interface uses artwork from [Geode](https://github.com/geode-sdk/geode) 6.1.0 under the [Boost Software License](assets/geode/LICENSE.txt). The catalog loads from [the Geode index](https://api.geode-sdk.org/v1/mods).
