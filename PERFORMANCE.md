# Geometry Web performance checks

The baseline was the same local source before the performance changes, including the pending Account and Secret Room work. Both runs used Phaser 3.90.0, its existing AUTO renderer selecting WebGL, and Edge at 1138 × 640 on the same Windows machine.

## Loading and frame times

Median of three fresh browser profiles, with a repeat visit in each. The local server delayed responses 20 ms and used a ten-minute HTTP cache. Menu time ends when the game reports its menu active. The Tower test waits 900 ms in the selector, then measures fetching the level and restarting the real scene until building finishes. The wait itself is outside the measurement. The direct test bypasses that prefetch opportunity.

| Measure | Baseline | Production build |
| --- | ---: | ---: |
| First menu | 1,892 ms | 888 ms |
| Repeat menu | 1,169 ms | 610 ms |
| Cold requests through menu | 189 | 113–115 |
| Cold response bodies | 20.27 MB | 14.52 MB |
| Decoded startup audio | 71.50 MB | 13.72 MB |
| Tower via selector | 370 ms | 209 ms |
| Tower direct | 355 ms | 353 ms |
| Tower frame time, median / p95 | 16.7 / 16.8 ms | 16.7 / 16.8 ms |
| Tower JS heap after GC | 51.7 MiB | 50.5 MiB |

The 90-frame Tower sample held 60 FPS in both builds. Direct launches are effectively tied. A trial that deferred both decoder files until play took 390 ms for direct launches, so the service worker now warms those two small files after the first menu appears. It skips this on constrained connections. Offline repeat startup and reading a previously requested level also passed with Edge's HTTP cache cleared. New assets still need a network connection.

The production test server used Brotli sidecars where available. With gzip alone it served about 14.62 MB and reached the first menu in 914 ms. GitHub Pages controls its own HTTP encoding. Real network latency, browser cache policy and device speed will change these numbers.

## Large levels

The generated fixture places a sprite and collider per object along a long runway. Load time starts with the packed string available. Checks cover movement, jumping, the last collider, and hiding and revealing the last sprite. These are single runs with 120 animation frames after loading.

| Measure | 200k baseline | 200k production | 250k production |
| --- | ---: | ---: | ---: |
| Load | 2,892 ms | 2,024 ms | 2,163 ms |
| JS heap after GC | 671.9 MiB | 631.3 MiB | 781.6 MiB |
| Direct world children | 30,018 | 253 | 311 |
| FPS | 60 | 60 | 60 |

Spatial pages cut the number of containers traversed per frame. All objects still occupy memory. Heap figures exclude GPU allocations and audio buffers. Dense scenes with many simultaneously visible effects, mobile devices and long sessions can give very different results.

## Focused measurements

- In alternating boot runs the first menu went from 1,383 ms to 1,086 ms after removing the fixed wait, then 895 ms with deferred practice and vault music, then 812 ms with deferred editor and level art. A saved track started in 7 ms in the production offline check.
- The macro buttons use one Phaser atlas instead of six texture sources. The PNG payload went from 273,669 to 168,696 bytes. The fire sheet goes from 1,896,950 PNG bytes to 991,065 bytes of gzipped BC3 on compatible WebGL devices. Base texture storage goes from 11,209,104 to 2,808,976 bytes. The PNG fallback retained all 1,408 frames when the BC3 request was deliberately aborted.
- Warm worker decoding of a 59,349-object file went from 124.7 to 32.1 ms. The 200k import benchmark went from 222.7 to 49.0 ms, or 44.1 ms in play mode. Separate comparisons measured worker reuse and native base64 (215.8 to 178.7 ms), native inflation (172.9 to 151.0 ms), WebAssembly scanning (154.1 to 62.2 ms), and avoiding per-row structured cloning (64.3 to 51.2 ms).
- In V8, parsing 59,349 records went from 103.68 to 73.76 ms. One million hitbox samples went from 47.02 to 7.04 ms with reuse. The shader reset harness constructed one pipeline across 100 attempts, down from 100.
- In Edge, 10,000 proximity checks on 200k synthetic colliders went from 110.2 to 11.3 ms. The collision-block test went from 21.7 to 0.5 ms. The editor opened 59,349 objects in 791 ms with 18 timer callbacks and exported the same header and records.

These measurements cover interacting changes as groups as well as isolated operations. They are not additive. Small differences within frame or run variation are inconclusive.

## Reproduce

Use Node 24 and Edge. The browser scripts also accept `CHROME_PATH` for a Chromium executable where indicated in their source. Supply a separate source directory for baseline comparisons. The full test suite has optional local data fixtures.

```sh
npm ci
npm run build
npm test
node --test tests/perf-production.mjs
node tools/bench.mjs ../baseline 3
node tools/bench.mjs dist 3
node tests/perf-large.mjs dist 200000
node tests/perf-large.mjs dist 250000
node tests/codec-bench.mjs ../baseline .
node tests/perf-game.mjs ../baseline
node tools/bench-cpu.mjs ../baseline .
```

Set `BOOT_TEST_ROOT=dist` for the production variant of `tests/perf-boot.test.mjs`. Set `DIRECT=1` to bypass the selector or `NO_BR=1` to force gzip in the local benchmark. The account UI test uses a browser-only Puter fixture. It does not issue a live login or store real account data.
