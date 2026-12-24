// Codex compresses its logs after about a week. Node before 22.15, and 23.0 to 23.7, cannot read
// zstd, which used to lose every month but the last without a word. Browsers cannot read it either.
import { Decompress } from "fzstd";

// Takes compressed chunks and gives the plain bytes, as far as the data is intact.
export async function* unzstd(source) {
  let parts = [];
  const stream = new Decompress((part) => parts.push(part.slice()));
  for await (const chunk of source) {
    stream.push(chunk);
    yield* parts;
    parts = [];
  }
}
