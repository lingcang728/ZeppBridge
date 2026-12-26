declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  interface HeifImage {
    get_width(): number;
    get_height(): number;
    display(into: { data: Uint8ClampedArray; width: number; height: number }, done: (result: unknown) => void): void;
  }
  const load: () => Promise<{ HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] } }>;
  export default load;
}
