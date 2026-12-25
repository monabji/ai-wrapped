// Visits, first-time exporters and images for each tagged link, since a given time.
export const linkReport =
  "SELECT tag, SUM(visit) AS visits, SUM(first) AS people, SUM(1 - visit) AS images FROM links WHERE at >= datetime(?) GROUP BY tag ORDER BY people DESC, visits DESC, tag";
