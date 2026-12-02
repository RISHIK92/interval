# @interval/video-render-native

`DisplayListNative({ list, onChoose?, measure?, families? })` draws a core `DisplayList` with react-native-svg.

- Path draw-on: `strokeDasharray="L L"` and `strokeDashoffset=L*(1-draw)`, where `L` comes from `pathLength()`. That is a pure-TS length for M L H V C Q Z (absolute and relative), so we never rely on `pathLength` support.
- Text reveal: a `ClipPath` rect of width `measure(text, font, size, weight) * reveal`. The default `measure` is core's static metrics, generated from the bundled font files.
- Fonts: `families` names the family the host registered for each font and weight (one static file each), and that text is drawn at weight 400 so Android doesn't bold a bold file again. Without it, text names core's `FONTS` families, which fall back to the system font on a phone.
- `choice` is a `G` with `onPress` that calls `onChoose(id, correct)`.

## Parity

`toTree(list)` returns a normalised tree (kind, geometry, colours, opacity, draw, reveal). The vitest suite renders `DisplayListNative` with react-test-renderer. `react-native-svg` is mocked as host elements named like their SVG tags, because react-native can't run in Node. The suite then checks the rendered output against `toTree()` for a fixture covering every node kind. The web renderer can reuse `toTree` the same way.

## Pixel parity on CI (not yet built)

1. Fixture lists: take a fixed set of `DisplayList` frames (several `draw`, `reveal` and `opacity` values).
2. Reference: render each frame with Remotion (`npx remotion still`) to PNG.
3. Candidate: serve a small Expo web page (`expo export -p web`, with react-native-web and react-native-svg) that draws the same list at the same size. Capture it with Playwright. For true device parity, use a Maestro or Detox screenshot on an iOS simulator and an Android emulator.
4. Diff with `pixelmatch` or `odiff` (anti-aliasing threshold about 0.1) and fail above about 0.5% differing pixels. Upload diffs as CI artifacts.
5. Bundle the same Outfit, JetBrains Mono and Kalam files in both. Text differences are the main source of noise.
