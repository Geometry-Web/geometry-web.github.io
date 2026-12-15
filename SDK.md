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
- For a trigger, use `triggerId` with a supported adapter. IDs 901, 1007, 1049, 1268, 1913 and 1935 select Move, Alpha, Toggle, Spawn, Zoom and Timewarp. `fields` maps numeric GD property keys to initial scalar values. Reserve 1, 2 and 3 for identity and coordinates. Values cannot contain commas or semicolons. Example zoom settings are `"triggerId": 1913, "fields": { "371": 1.25, "10": 0.5 }`. Supported behavior is limited to the corresponding Phaser handler.

### Packs and level files

The [sample pack](assets/scripts/platform/example.json) lists required metadata. Set `apiVersion` to 1, `gd` to `2.209` or `*`, and `dependencies` to an array of required enabled pack IDs. The confirmation lists each requested permission. `items` adds item definitions, `labels` maps object IDs to Find labels, `theme` sets a hex accent for panel buttons, and `geode` attaches a note to the declared mod using `{ "id": "vendor.mod", "note": "Adds garden tiles" }`. Disable dependent packs before removing their dependencies. Reopen an editor after changing enabled packs.

The temporary numeric ID in Phaser only exists for rendering. The saved object stores the namespaced ID in field 1 and URI-encoded JSON properties in `kWD`. A `.wd` file is UTF-8 JSON with `webDashers: 1`, the XML level in `xml` and referenced definitions in `items`. Embedded definitions remain scoped to that project. A recipient needs matching local asset paths for custom images. Native exports are blocked for namespaced objects. Use a duplicate and remove or replace them before exporting GMD or GDLVL.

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

- A compatible manifest may include a `webdashers` v1 pack. The Geode panel offers **Review editor pack** before installation. For native packages whose schema excludes custom fields, distribute the JSON pack separately and include the `geode` permission and mapping.
- For supported bool, string, int and float manifest settings the user can export `{ "protocol": 1, "id": "garden.tools", "version": "v1.0.0", "settings": { "enabled": true } }`. A cooperating mod must explicitly import the file and validate its own ID, version and values. There is no automatic write to the native installation or native process connection.
- `/v1/gd/<endpoint>` forwards only allowlisted public fields for search, download, timed levels, song info and public profile queries to the fixed GD server. The server supplies version parameters. Responses are text. This route takes no credentials or arbitrary URLs.
