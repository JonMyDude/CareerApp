# Brand tab: car mode (v1)

## Context
This is a new eighth tab, **Brand**: a recognition quiz with no AI call. v1 has one mode, **Avtomobili** (cars). Before a round the user chooses one of two question types:
- **Logo**: one logo is shown, with 4 brand names to pick from.
- **Avto**: one car photo is shown, with 4 names to pick from. These are brand names; the data also stores each photo's model, so model names can be offered later without new data.

A **clothing** mode comes later. It should be a new data file and one more option in the mode control, with no new code paths.

The closest existing tab is **GeoFind**, and this tab copies its pattern:
- bundled data built once by a script and committed
- a progress document in the cloud
- no AI call
- `inMore` on the phone

## Answers to the two questions
- **Do the images need downloading?** Yes, but only once, by a developer script (`npm run brand:build`). They are not downloaded at runtime. CLAUDE.md allows the app to talk only to its own cloud, so the app can't link to images on other sites. The script fetches each file from **Wikimedia Commons**. It keeps a file only if Commons reports a free licence (`extmetadata.LicenseShortName`: PD / CC0 / CC BY / CC BY-SA). It resizes each file with the already-installed `@napi-rs/canvas` into WebP: about 256 px for logos (SVG is rasterised) and about 640 px wide for car photos. It writes credits to `attribution.json`. The images are committed to `src/renderer/src/brand/`, the same way GeoFind commits `geo/*.json`, so they work offline in all three apps.
- **Will it fit in Cloudflare?** Easily. A set of about 60 brands is roughly 120 files, around 8 KB per logo and 40 KB per photo, so about **3–4 MB**. The free plan's static assets limit is 20,000 files and 25 MiB per file. The images are static assets from the Vite build. They are not part of the Worker script, so the Worker's 3 MB limit doesn't apply. The Durable Object only gets one small `brand-history` document. The Android APK grows by the same 3–4 MB.
- **Caveat:** brand logos are trademarks. The licence filter keeps only files Commons hosts as free (most simple and text logos qualify). A brand whose logo isn't free on Commons (for example a detailed crest) is skipped for the logo question, or for the whole set. If the full set matters more than that filter, use the fallback: follow the Matura pattern instead, with a gitignored `brand-data/` folder, publishing to `dist-web/brand/`, and images served as base64 through an authenticated API op (`MaturaImages.tsx` shows how). Don't start with the fallback: it means a network fetch for every image and more code.

## Files

**New**
- `scripts/brand/cars.json`: a hand-curated list `{ id, name, logo: "File:….svg", photos: [{ file: "File:….jpg", model }] }`, with about 60 brands that are common in Slovenia and Europe.
- `scripts/brand/build.ts`: Commons API `action=query&prop=imageinfo&iiprop=url|extmetadata`, then the licence filter, download, resize and WebP encode (`@napi-rs/canvas`, the same way `scripts/matura/build.ts` uses it), then write `src/renderer/src/brand/cars/<id>-logo.webp`, `<id>-<n>.webp`, `cars.json` (`{ brands: [{ id, name, logo?, photos: [{ src, model }] }] }`) and `attribution.json`. Add `"brand:build"` to `package.json` next to `geo:build`.
- `src/shared/brand.ts`: types, `BRAND_ID` regex, `BrandHistory`, and a `pickOptions(correct, pool, 3)` helper. **Reuse `pickTargets` from `src/shared/geo.ts`.** It is already generic (`<T extends {id}>`), so import it as is or move it to `shared/queue`-style common code. Don't copy it.
- `src/core/brand.ts`: a copy of `src/core/geo.ts` with the doc renamed to `brand-history` and the id check changed to `BRAND_ID`. History keys are `logo:<id>` / `car:<id>:<n>`.
- `src/renderer/src/store/useBrandStore.ts`: a copy of `useGeoStore.ts` with setup `{ category: 'cars', question: 'logo' | 'car', count, mode }`, `start`, `answer`, `next`, `forget`, and localStorage setup.
- `src/renderer/src/tabs/BrandTab.tsx`: inside `Page`. Setup uses `SegmentedControl` (category, with only Avtomobili for now; question Logo / Avto; count from `GEO_COUNTS`; mode Naključno / Ponovi zgrešene). The round has an image card plus a 2×2 grid of option buttons, `QuizProgress`, Enter for next and keys 1–4 to answer (`isTypingTarget` from `lib/hotkeys`). The results screen follows GeoFind's. The data loads lazily with `import.meta.glob('../brand/cars/*.webp', { eager: false, query: '?url' })` and `import('../brand/cars.json')`, the same way GeoFind loads its JSON on first open. Card and button presets come from `theme/styles.ts`, and there are no hardcoded colours. Logos go on a light `--app-paper`-style tile so dark logos stay visible in dark mode. If a new variable is needed, add it to `theme.css` in both theme blocks.

**Edited (copy GeoFind's line in each)**
- `src/core/docs.ts`: add `'brand-history'` to `DOC_NAMES`.
- `src/shared/ipc.ts`: `brandHistory/brandRecord/brandReset` channels and the `brand` API.
- `src/core/ops.ts`: the three ops.
- `src/main/ipc.ts`, `src/preload/index.ts`, `src/renderer/src/webApi.ts`, `src/renderer/src/androidApi.ts`: wherever `geo` is wired. Grep `geoHistory` to find every place.
- `src/renderer/src/store/useNavStore.ts`: add `'brand'` to `TabId`.
- `src/renderer/src/tabs/config.tsx`: `{ id: 'brand', label: 'Brand', icon: <LuCar />, Component: BrandTab, inMore: true }`.
- `src/core/ops.test.ts`: one test for `brand:record` / `brand:history`, copied from the geo test.
- `README.md`: a "## Brand" section covering data, licence filter, attribution and how to add a category. Add the attribution credits to the Settings page or README, as GeoFind does for OSM.
- `CLAUDE.md`: entry 8 in "The tabs", `brand-history` in the Storage list, and "Eight tabs" in the intro.

## Clothing later
Add `scripts/brand/clothing.json`. The build writes `brand/clothing/…`, and the category control gets a second option. For clothing, the "car" question would become a product photo. Copyright is tighter there: clothing product photos are rarely free on Commons, so the licence filter may leave that question type thin.

## Verification
1. `npm run brand:build`: check the counts, any skipped non-free files, and that `attribution.json` exists.
2. `npm test`: the ops test passes.
3. `npm run dev` (Electron): open Brand, play a 5-question round of each type, check that `brand-history` updates and that "Ponovi zgrešene" replays misses. Check dark mode and a phone width (More menu).
4. `npm run dev:web`: same flow through the Worker, and confirm the Network tab shows no request to a third-party host.
