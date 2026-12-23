// Where the "sponsor" links on the site lead.
export const sponsorLink =
  "mailto:doodleanna007@gmail.com?subject=" +
  encodeURIComponent("Sponsoring tokenflex.codes");

// The ad space on the public site, hidden while this is null. To sell it, fill in one object, put the
// image in public/sponsors/, then rebuild and redeploy.
// Plain image and link only: no third-party scripts, because this page reads
// people's usage files.
export const sponsor = null;
// export const sponsor = {
//   name: "Acme",
//   href: "https://acme.example",
//   image: "/sponsors/acme.png", // 1200 × 200
// };
