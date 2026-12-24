// Tells the public site's counter that an image was exported. Sends the button and size only.
export function countExport(kind, size) {
  if (import.meta.env.MODE !== "hosted") return;
  try {
    const first = !localStorage.getItem("tokenflex-exported");
    localStorage.setItem("tokenflex-exported", "1");
    fetch("/api/count", {
      method: "POST",
      keepalive: true,
      body: JSON.stringify({ kind, size, first }),
    }).catch(() => {});
  } catch {
    // Counting must never get in the way of an export.
  }
}
