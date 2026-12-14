# Studio SDK v1

Use **Custom Items → Install manifest** with [example.json](assets/studio/example.json). Review the requested permissions and enable it. Create a level, expand **Browse & place objects**, search for marker and click the result. The editor places it at the snapped center. Save and reopen a .wd project to verify its definition travels with it.

Trusted first-party code running after the page module loads can also register a single persistent JSON item.

```js
await WebDashers.registerItem({
  apiVersion: 1,
  id: 'my_pack:guide',
  name: 'Guide',
  category: 'Markers',
  color: '#71f291',
  properties: { solid: false, editable: true },
  metadata: { author: 'Example' }
})
```

Registration resolves to the ID. Duplicate IDs and unsupported versions reject. Import the same object or an array through **Import item JSON**. IDs contain two names separated by one colon. Names accept letters, digits, underscores, dots and hyphens. Optional texture, sprite and icon paths must point to deployed PNG, JPEG (.jpg) or WebP files under assets/. The preview uses the texture, sprite, icon or color in that order. Asset files are not bundled in a project.

Properties and metadata are JSON annotations. They do not add collisions or game logic. Per-instance data uses the raw ordered level record with property 1 set to the namespaced ID. Use the property inspector for numbered fields. .wd is a JSON envelope with webDashers set to 1, an XML string named xml and an items array. Imported definitions stay within their project and override same-ID previews there. The editor blocks GD exports and Create copies for namespaced objects.

## Manifest contract

Require a unique id, name, description, author, version, apiVersion 1, permissions and dependencies. Dependencies list enabled extension IDs. An optional gd target accepts 2.209 or *. Supported permissions correspond to JSON fields.

| Field | Effect |
| --- | --- |
| items | Array of item definitions |
| labels | Map from object ID to display text |
| theme | Six-digit hex accent color |
| geode | Object with id and note displayed on a matching imported mod |

The host interprets data only. Arbitrary JS, executable importers, privileged APIs and file operations are outside this contract. Use **Disable** or **Uninstall** in Custom Items. Disable dependents first. Existing .wd files retain embedded definitions.

## Integration points for maintainers

* format.mjs exposes read(Uint8Array, name), raw(level), and write(level, kind, catalog). Supported output kinds are original, wd, gmd and gdlvl. Set edited when changing rows programmatically. Preserve unknown metadata and validate output by reopening.
* levels.mjs exposes request(download, params) using the existing window.fetchGdApi. Search passes false with type, str and page. Download passes true with levelID. Only public requests are supported.
* extensions.mjs handles item, plugin, mod and checks. The mod manager imports selected mod.json files or root manifests in .geode packages. A folder scan reads matching entries once. The settings draft supports bool, string, int and float fields. Review the exported JSON manually. No connection to a running Geode instance is implied.
* Add regression tests under tests before extending the schema. Keep user-supplied data out of executable contexts.
