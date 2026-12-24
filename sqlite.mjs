import { execFile } from "node:child_process";

// Rows of a read-only query. Node before 22.13 cannot open SQLite files itself. There the
// sqlite3 command is used, which macOS includes.
export async function querySqlite(file, sql) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    return new Promise((resolve, reject) =>
      execFile(
        "sqlite3",
        ["-readonly", "-json", "-cmd", ".timeout 2000", file, sql],
        { maxBuffer: 2 ** 29, windowsHide: true },
        (error, out) =>
          error ? reject(error) : resolve(JSON.parse(out || "[]")),
      ),
    );
  }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    // Wait for a tool that is just writing. Older versions of Node ignore the option for this.
    db.exec("PRAGMA busy_timeout = 2000");
    // Not iterate(): some versions of Node 22 and 23 drop the statement while it still runs.
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}
