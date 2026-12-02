// Expo's ambient types (process.env, require), referenced here so a fresh checkout has
// them: expo-env.d.ts says the same but is generated and ignored, and CI has none.
/// <reference types="expo/types" />

// Metro resolves a bundled font file to its asset id, which expo-font loads.
declare module "*.ttf" {
  const asset: number;
  export default asset;
}
