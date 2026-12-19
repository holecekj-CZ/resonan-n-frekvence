import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web/LoadSkiaWeb";

// A plain file from public/: in Quick view, CanvasKit doesn't load through Metro's asset route (a require of the .wasm).
// Copy of canvaskit-wasm 0.41.0 bin/full, the version @shopify/react-native-skia installs.
const CANVASKIT_URL = "/wasm/canvaskit.wasm";

// Skia captures CanvasKit when its module first runs, and in dev Expo Router runs every route module before any layout renders.
LoadSkiaWeb({ locateFile: () => CANVASKIT_URL })
  .catch((error: unknown) => console.error("Skia could not load CanvasKit; Skia views will not render on web.", error))
  .then(() => require("expo-router/entry"));
