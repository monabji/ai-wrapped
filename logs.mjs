// Finds and reads the log files that coding tools keep on this computer.
import { createReadStream } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { unzstd } from "./zstd.js";

// Home folders to search. Inside WSL, tools installed on Windows keep their logs there.
export async function homeRoots() {
  const roots = [homedir()];
  if (process.env.WSL_DISTRO_NAME) {
    const users = "/mnt/c/Users";
    for (const name of await readdir(users).catch(() => []))
      if (!/^(All Users|Default.*|Public|desktop\.ini)$/i.test(name))
        roots.push(join(users, name));
  }
  return roots;
}

// Files whose names match, at most `depth` folders below the given ones.
export async function logFiles(roots, pattern, depth = Infinity) {
  const files = [];
  const visited = new Set();
  async function walk(dir, depth) {
    let entries;
    try {
      // History moved to another drive is linked, and T3 Code links folders of several
      // accounts to one. Each real folder is read once.
      const real = await realpath(dir);
      if (visited.has(real)) return;
      visited.add(real);
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // missing, or not ours to read: keep what the other folders have
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      const info = entry.isSymbolicLink()
        ? await stat(path).catch(() => null)
        : entry;
      if (info?.isDirectory()) depth && (await walk(path, depth - 1));
      else if (info?.isFile() && pattern.test(entry.name)) files.push(path);
    }
  }
  for (const root of roots) await walk(root, depth);
  return files;
}

// Parses only lines containing one of the markers; everything else, including prompts, is dropped.
export async function readEntries(path, markers, visit) {
  const source = createReadStream(path);
  let input = source;
  if (path.endsWith(".zst") && zlib.createZstdDecompress) {
    input = zlib.createZstdDecompress();
    source.on("error", (error) => input.destroy(error));
    source.pipe(input);
  } else if (path.endsWith(".zst")) input = Readable.from(unzstd(source));
  let failure;
  input.on("error", (error) => {
    failure = error;
  });
  try {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      if (!markers.some((marker) => line.includes(marker))) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      } // partially written line
      if (entry) visit(entry);
    }
  } catch (error) {
    failure ??= error;
  } finally {
    source.destroy();
  }
  // A log may be rotated away or still being compressed: keep what was readable.
  if (
    failure &&
    !["ENOENT", "EACCES", "EPERM"].includes(failure.code) &&
    !path.endsWith(".zst")
  )
    throw failure;
}

// Numeric summaries of unchanged files are kept in memory, so repeat requests are quick.
const cache = new Map();
export async function parseAll(files, parse) {
  const results = new Array(files.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < files.length) {
        const i = next++;
        const info = await stat(files[i]).catch(() => null);
        if (!info) continue;
        // SQLite writes recent changes to a second file.
        const recent = await stat(files[i] + "-wal").catch(() => null);
        const version = [info, recent]
          .map((f) => `${f?.size}:${f?.mtimeMs}`)
          .join();
        const hit = cache.get(files[i]);
        if (hit?.version === version) {
          results[i] = hit.value;
          continue;
        }
        results[i] = await parse(files[i]);
        if (results[i]) cache.set(files[i], { version, value: results[i] });
      }
    }),
  );
  return results.filter(Boolean);
}
