import { Skia, type SkRuntimeEffect } from "@shopify/react-native-skia";

/** Compiles SkSL at module scope; a shader that fails to compile throws here instead of silently drawing nothing. */
export function compileShader(name: string, sksl: string): SkRuntimeEffect {
  const effect = Skia.RuntimeEffect.Make(sksl);
  if (!effect) throw new Error(`${name} shader failed to compile`);
  return effect;
}
