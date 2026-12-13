// Loader ESM sólo para el servidor de desarrollo: redirige @netlify/blobs al mock.
export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@netlify/blobs') {
    return {
      url: new URL('./blobs-mock-esm.mjs', import.meta.url).href,
      shortCircuit: true
    }
  }
  return nextResolve(specifier, context)
}
