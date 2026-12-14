# WEB DASHERS migration plan

The static client loads global JavaScript, Phaser, pako and object definitions via index.html. LevelEditor binds methods to GameScene. It already has timeline, selection, camera, snapping and property controls. Its serializer rewrites raw properties, filters ID 749 and synchronously gzips and base64 encodes created_levels in localStorage. Downloaded levels use GDLevelDB. UI scene, GDapiWrapper and config use a configurable proxy for search, songs, daily/weekly and downloads. Local preferences and records are not evidence of an authenticated profile. No authorized account provider was identified. Large synchronous string conversions, repeated object table allocation and eager asset loading are risks.

1. Add bounded worker codecs and XML dictionary editing. Keep original bytes, ordered records and opaque fields. Verify against bundled data before wiring saves.
2. Add a versioned data-only extension registry and Geode manifest checks. Keep browser-only objects in portable projects.
3. Add a lazy workspace to the existing page with a separate IndexedDB library. Import copies from Create and explicitly publish copies back to Create. Never upgrade saves in place. Reuse existing network transport and measure actual timings.
4. Exercise browser flows, network failures and round trips. Document limitations and rollback. Preserve the existing Phaser player and its supported gameplay subset.
## Install and migrate

Run `npm ci` with Node 24, then `npm start`. Open the printed localhost address and select **Studio** in the upper right. Use localhost or HTTPS for browser storage, UUIDs and workers. Deploy index.html and the full assets and wd_branding directories together with JavaScript MIME types for .mjs. There is no build step. The fflate UMD bundle and license are copied from the locked package into assets/scripts/libs. The existing proxy configuration stays in index.html and assets/scripts/utils/config.js.

Use the same scheme, host, port and browser profile as before to see existing saves. Back up important data before switching hosts. Studio never bulk converts existing saves. Open **Collections → Open copy** on a Create level or drop a supported file. Save explicitly to store a separate version in WebDashersStudio IndexedDB. Titles, thumbnails, folder and collection labels are local. Export .wd to move projects between browsers. Use **Original** to recover the input bytes. If storage is full, download a file before closing the page.

**Copy to Create** adds a new local entry in created_levels for the existing Phaser editor. Reopen the Create menu to see it. This path transfers gameplay data and basic metadata. Official song interpretation, triggers and the legacy editor's normalization can change behavior. Keep the Studio master. Neither editing surface automatically updates the other. Returning to the game keeps unsaved Studio changes in memory until reload.

To roll back, export .wd backups, then restore the prior static deployment on the same origin. Older clients ignore WebDashersStudio, wd.* preferences and the wd-search-v1 cache. Copies explicitly made in Create remain there. Clearing site data also erases local game saves.

## Validation

Run `npm test` with Edge installed, or set CHROME_PATH to a Chromium executable. Tests use a temporary browser profile and an ephemeral loopback server. Optional PowerShell settings follow.

```powershell
$env:GMD_SAMPLE = 'C:\samples\sample.gmd;C:\samples\sample.gdlvl'
$env:MOD_SAMPLE = 'C:\samples\mod.json'
$env:STRESS = '1'
$env:LIVE_GD = '1'
npm test
```

LIVE_GD runs an informational search through the configured transport. Inspect its printed result separately. A test pass does not guarantee upstream availability. STRESS samples the JS heap and an interval during 30 repeated loads. This checks responsiveness during parsing only.

External testing used [gmdkit's offline sample](https://github.com/UHDanke/gmdkit/blob/HEAD/data/gmd/offline/example_level.gmd), [GD Randomizer](https://github.com/Ekp14-dev/Geometry-dash-level-gdlvl), [Dark Conviction](https://github.com/daviddominic-lgtm/gdlvls) and [GDShare's manifest](https://github.com/HJfod/GDShare/blob/HEAD/mod.json). They are not redistributed. The archive test wraps the manifest in a generated ZIP. Round trips compare decoded level strings. They do not verify acceptance by the desktop game.

## Support boundaries

* The reader detects UTF-8, gzip bytes, Base64 and URL-safe Base64 compressed strings, single XML dictionaries and v1 .wd files by content. A final null terminator is tolerated. XML dictionaries preserve unknown nodes and raw records retain ordering and repeated keys. XML whitespace, declarations and compression may change on export. Original is the byte-preserving option.
* Limits are 32 MiB per input and inflated layer, approximately 300,000 records and 1 MiB per object. GMD2 archives, binary plists, save databases, ambiguous XML and unsupported schemas are rejected. Native export requires GD short keys. XML, preview and individual edits still use the main thread. Main-game startup remains asset intensive.
* Game code 22 identifies the release family. Binary code 51 is used for 2.209 requests. Generic property editing, trigger lookup and structure previews do not simulate every gameplay object. Unsupported property diagnostics list keys outside the inspector's recognized set. The original game remains the playback engine.
* Level search, ID lookup, timed downloads and creator data depend on live services. The existing transport can send public queries to third-party proxies. Studio keeps up to 12 recent results in memory and 24 public search pages in Cache Storage when available. Saved results are labeled on network failure. Offline app startup is not provided. No credentials are collected. No account sync or global ranking provider is configured.
* Geode metadata is user-selected. Compatibility checks use declared platform targets and simple version constraints. They cannot establish runtime compatibility. No native loader, background companion, live settings writes or arbitrary third-party code is installed.

Format references include [GD Docs client levels](https://boomlings.dev/resources/client/level), [search](https://boomlings.dev/endpoints/levels/getGJLevels21), [download](https://boomlings.dev/endpoints/levels/downloadGJLevel22), [Geode configuration](https://github.com/geode-sdk/docs/blob/main/mods/configuring.md) and [GDShare](https://github.com/HJfod/GDShare). GD Docs describes community observations of the game protocol. It is not an authorization provider.
