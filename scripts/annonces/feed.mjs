/**
 * The intranet's listing export: checking it and turning one listing into a
 * horse entry of the site's `chevaux` collection.
 *
 * Pure functions, no I/O, so the tests can exercise every rule directly.
 * The export contract (schema "passerelle-annonces/v1") is published by the
 * intranet; this file only reads the fields the site shows.
 */

import { createHash } from "node:crypto";

export const SCHEMA = "passerelle-annonces/v1";

/** The host the intranet writes in its media links, whatever address the export is read at. */
export const INTRANET_HOST = "intranet.passerelle-trotteurs.fr";

/** Every key a listing must carry. Extra keys are ignored, never read. */
export const KEYS = [
  "uuid", "version", "rubrique", "nom", "annee_naissance", "age", "sexe", "taille", "departement",
  "disciplines", "prix_ttc", "devise", "niveau_cavalier", "niveau_encadre", "mode_de_vie", "ferrure",
  "ferrure_orthopedique", "caractere", "travail", "photos", "videos", "publie_le", "mis_a_jour_le",
];

/** Cloudflare Pages refuses any file over 25 MiB. */
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX16 = /^[0-9a-f]{16}$/;

/**
 * Contact details have no place in a listing: buyers go through Passerelle.
 * The intranet already refuses them; finding one here means the export is
 * broken, so the whole import stops.
 */
const CONTACT = [
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /(?:\+33\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/,
  /\bhttps?:\/\//i,
  /\bwww\.\S/i,
];

/** Video formats the site publishes; any other video is left out, with a warning. */
const VIDEO_TYPES = {
  "video/mp4": { extension: "mp4", type: "video/mp4" },
  "video/quicktime": { extension: "mp4", type: "video/mp4" },
  "video/x-m4v": { extension: "mp4", type: "video/mp4" },
  "video/webm": { extension: "webm", type: "video/webm" },
};

/** Overseas départements, absent from the map file used by the network map. */
const OVERSEAS = {
  971: "Guadeloupe",
  972: "Martinique",
  973: "Guyane",
  974: "La Réunion",
  976: "Mayotte",
};

export class FeedError extends Error {}

/**
 * The feed version as the intranet computes it: it covers every listing's
 * UUID and version, so a truncated or altered feed does not match it.
 */
export function feedVersion(listings) {
  const joined = listings.map((listing) => `${listing.uuid}:${listing.version}`).join(",");
  return createHash("sha256").update(joined).digest("hex").slice(0, 16);
}

/**
 * Checks the top of the feed; returns its version.
 */
export function checkEnvelope(feed) {
  if (feed === null || typeof feed !== "object" || Array.isArray(feed)) {
    throw new FeedError("L’export n’est pas un objet JSON.");
  }
  if (feed.schema !== SCHEMA) {
    throw new FeedError(`Schéma inattendu (attendu ${SCHEMA}).`);
  }
  if (typeof feed.version !== "string" || !HEX16.test(feed.version)) {
    throw new FeedError("Version du flux absente ou invalide.");
  }
  if (!Array.isArray(feed.annonces)) {
    throw new FeedError("Liste des annonces absente.");
  }
  return feed.version;
}

/**
 * Checks the whole feed. Returns the listings, cleaned, and the warnings.
 * Throws FeedError on anything that could publish wrong or private data.
 *
 * @param {unknown} feed Parsed JSON.
 * @param {string} feedUrl The export URL: media are downloaded from the same place.
 * @param {number} [currentYear]
 */
export function checkFeed(feed, feedUrl, currentYear = new Date().getUTCFullYear()) {
  const version = checkEnvelope(feed);
  const warnings = [];
  const listings = feed.annonces.map((raw, index) => checkListing(raw, index, feedUrl, currentYear, warnings));
  const seen = new Set();
  for (const listing of listings) {
    if (seen.has(listing.uuid)) {
      throw new FeedError(`Annonce ${listing.uuid} présente deux fois.`);
    }
    seen.add(listing.uuid);
  }
  if (feedVersion(listings) !== version) {
    throw new FeedError("La version du flux ne correspond pas à son contenu (flux tronqué ou altéré).");
  }
  return { version, listings, warnings };
}

function checkListing(raw, index, feedUrl, currentYear, warnings) {
  const where = `Annonce n° ${index + 1}`;
  const fail = (message) => {
    throw new FeedError(`${where} : ${message}`);
  };
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) fail("n’est pas un objet.");
  const missing = KEYS.filter((key) => !Object.hasOwn(raw, key));
  if (missing.length) fail(`champs manquants : ${missing.join(", ")}.`);
  const extra = Object.keys(raw).filter((key) => !KEYS.includes(key));
  if (extra.length) {
    // Key names only: the values may be personal data and logs are public.
    warnings.push(`${where} : champs inconnus ignorés (${extra.join(", ")}).`);
  }

  const text = (key, max, nullable = true) => {
    const value = raw[key];
    if (value === null && nullable) return null;
    if (typeof value !== "string" || value.trim() === "" || value.length > max) fail(`${key} invalide.`);
    return value.trim();
  };
  const choice = (value, key) => {
    if (
      value === null || typeof value !== "object" || Array.isArray(value)
      || typeof value.label !== "string" || value.label.trim() === "" || value.label.length > 80
    ) {
      fail(`${key} invalide.`);
    }
    return value.label.trim();
  };
  const choices = (key) => {
    if (!Array.isArray(raw[key])) fail(`${key} invalide.`);
    return raw[key].map((value) => choice(value, key));
  };
  const optionalChoice = (key) => (raw[key] === null ? null : choice(raw[key], key));
  const mediaUrl = (url, fileId, key) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      fail(`${key} : adresse invalide.`);
    }
    // The token goes with each download, so only to this listing's media on
    // the export's own host. The link may name that host or the intranet's (the
    // export is read through a tunnel), but the download always uses the
    // export's own address (https): the token never goes anywhere else, nor in
    // clear to a server that writes its links in http behind a proxy.
    const feed = new URL(feedUrl);
    const path = `${feed.pathname.replace(/\/+$/, "")}/media/${raw.uuid}/${fileId}`;
    if (![feed.hostname, INTRANET_HOST].includes(parsed.hostname) || parsed.search || parsed.hash || parsed.pathname !== path) {
      fail(`${key} : le média ne vient pas de l’export.`);
    }
    const download = new URL(feed.href);
    download.pathname = path;
    download.search = "";
    download.hash = "";
    return download.href;
  };
  const id = (value, key) => {
    if (!Number.isSafeInteger(value) || value <= 0) fail(`${key} : identifiant invalide.`);
    return value;
  };

  if (typeof raw.uuid !== "string" || !UUID.test(raw.uuid)) fail("uuid invalide.");
  if (typeof raw.version !== "string" || !HEX16.test(raw.version)) fail("version invalide.");
  if (raw.rubrique !== "vente") fail("rubrique inconnue.");
  if (raw.devise !== "EUR") fail("devise inconnue.");
  if (raw.sexe !== null && !["hongre", "jument", "entier"].includes(raw.sexe)) fail("sexe invalide.");
  if (raw.annee_naissance !== null && (!Number.isInteger(raw.annee_naissance)
    || raw.annee_naissance < 1990 || raw.annee_naissance > currentYear)) {
    fail("année de naissance invalide.");
  }
  if (raw.prix_ttc !== null && (!Number.isInteger(raw.prix_ttc) || raw.prix_ttc < 0 || raw.prix_ttc > 1_000_000)) {
    fail("prix invalide.");
  }
  if (raw.departement !== null && !(typeof raw.departement === "string" && /^(\d{2,3}|2A|2B)$/.test(raw.departement))) {
    fail("département invalide.");
  }
  if (typeof raw.ferrure_orthopedique !== "boolean") fail("ferrure_orthopedique invalide.");
  if (typeof raw.mis_a_jour_le !== "string" || Number.isNaN(Date.parse(raw.mis_a_jour_le))) {
    fail("date de mise à jour invalide.");
  }
  if (!Array.isArray(raw.photos) || raw.photos.length === 0) fail("au moins une photo est attendue.");
  if (!Array.isArray(raw.videos)) fail("videos invalide.");

  const nom = text("nom", 120, false);
  const listing = {
    uuid: raw.uuid,
    version: raw.version,
    nom,
    annee: raw.annee_naissance,
    sexe: raw.sexe,
    taille: text("taille", 60),
    departement: raw.departement,
    disciplines: choices("disciplines"),
    prix: raw.prix_ttc,
    niveauCavalier: optionalChoice("niveau_cavalier"),
    niveauEncadre: optionalChoice("niveau_encadre"),
    modeDeVie: choices("mode_de_vie"),
    ferrure: optionalChoice("ferrure"),
    ferrureOrthopedique: raw.ferrure_orthopedique,
    caractere: text("caractere", 6000),
    travail: text("travail", 6000),
    misAJourLe: new Date(raw.mis_a_jour_le).toISOString().slice(0, 10),
    photos: raw.photos.map((photo, n) => {
      const key = `photo ${n + 1}`;
      if (photo === null || typeof photo !== "object" || photo.mime !== "image/jpeg") fail(`${key} invalide.`);
      const fileId = id(photo.id, key);
      return { id: fileId, url: mediaUrl(photo.url, fileId, key) };
    }),
    videos: raw.videos.map((video, n) => {
      const key = `vidéo ${n + 1}`;
      if (video === null || typeof video !== "object") fail(`${key} invalide.`);
      if (typeof video.mime !== "string") fail(`${key} : format invalide.`);
      if (!Number.isSafeInteger(video.taille_octets) || video.taille_octets < 0) fail(`${key} : taille invalide.`);
      const fileId = id(video.id, key);
      // kind null: a format the site does not publish (the import skips it).
      return { id: fileId, url: mediaUrl(video.url, fileId, key), size: video.taille_octets, kind: VIDEO_TYPES[video.mime] ?? null };
    }),
  };

  const texts = [
    listing.nom, listing.taille, listing.caractere, listing.travail, listing.niveauCavalier,
    listing.niveauEncadre, listing.ferrure, ...listing.disciplines, ...listing.modeDeVie,
  ];
  if (texts.some((value) => value !== null && CONTACT.some((pattern) => pattern.test(value)))) {
    fail("le texte contient des coordonnées (e-mail, téléphone ou lien).");
  }
  return listing;
}

/** Lowercase ASCII words joined by hyphens: "Écho du Pré" → "echo-du-pre". */
export function slugify(value) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

/** The page address of a listing: its name plus the start of its UUID. */
export function slugOf(listing) {
  const name = slugify(listing.nom);
  return `${name ? `${name}-` : ""}${listing.uuid.slice(0, 8)}`;
}

/** "650 € TTC", "1 200 € TTC", or "Nous contacter" without a price. */
export function priceLabel(price) {
  if (price === null) return "Nous contacter";
  return `${String(price).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} € TTC`;
}

/** "Calvados (14)" from "14", using the map file's names. */
export function departementLabel(code, names) {
  if (code === null) return null;
  const name = names[code] ?? OVERSEAS[code];
  return name ? `${name} (${code})` : code;
}

/**
 * Front matter of the horse entry. The free texts stay plain strings in the
 * front matter, rendered escaped by the page: never Markdown or HTML.
 */
export function entryData(listing, files, names) {
  const resume = [
    listing.disciplines.length ? `Disciplines : ${listing.disciplines.join(", ")}.` : "",
    listing.niveauCavalier ? `Niveau du cavalier : ${listing.niveauCavalier}.` : "",
  ].filter(Boolean).join(" ") || "Trotteur Français proposé à la vente par une structure du réseau Passerelle.";

  return {
    slug: slugOf(listing),
    nom: listing.nom,
    statut: "vente",
    annee: listing.annee ?? undefined,
    sexe: listing.sexe ?? undefined,
    taille: listing.taille ?? undefined,
    departement: departementLabel(listing.departement, names) ?? undefined,
    participation: priceLabel(listing.prix),
    resume,
    photos: files.photos.map((src, n) => ({ src, alt: `${listing.nom} — photo ${n + 1}` })),
    videos: files.videos.map((video) => ({ src: video.src, title: `${listing.nom} en vidéo`, type: video.type })),
    updated: listing.misAJourLe,
    intranet: {
      uuid: listing.uuid,
      version: listing.version,
      disciplines: listing.disciplines,
      niveauCavalier: listing.niveauCavalier ?? undefined,
      niveauEncadre: listing.niveauEncadre ?? undefined,
      modeDeVie: listing.modeDeVie,
      ferrure: listing.ferrure ?? undefined,
      ferrureOrthopedique: listing.ferrureOrthopedique,
      caractere: listing.caractere ?? undefined,
      travail: listing.travail ?? undefined,
    },
  };
}

/** First line of every generated file: how the importer recognises its own. */
export const GENERATED_MARK = "# Généré par scripts/annonces/import.mjs depuis l’export de l’intranet. Ne pas modifier.";

/**
 * The Markdown file. YAML front matter where every string is JSON-quoted
 * (valid YAML), keys in a fixed order, so the same listing always gives the
 * same bytes.
 */
export function entryFile(data) {
  return `---\n${GENERATED_MARK}\n${yaml(data, "")}---\n`;
}

function yaml(value, indent) {
  let out = "";
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    out += `${indent}${key}:${scalarOrBlock(item, indent)}`;
  }
  return out;
}

function scalarOrBlock(item, indent) {
  if (Array.isArray(item)) {
    if (item.length === 0) return " []\n";
    return `\n${item.map((element) => {
      if (element !== null && typeof element === "object") {
        const body = yaml(element, `${indent}    `);
        return `${indent}  - ${body.slice(indent.length + 4)}`;
      }
      return `${indent}  - ${quote(element)}\n`;
    }).join("")}`;
  }
  if (item !== null && typeof item === "object") {
    return `\n${yaml(item, `${indent}  `)}`;
  }
  return ` ${typeof item === "string" ? quote(item) : String(item)}\n`;
}

/**
 * A YAML double-quoted string. JSON escaping is valid YAML; the characters
 * some YAML readers treat as line breaks or reject are escaped as well.
 */
function quote(value) {
  return JSON.stringify(String(value)).replace(
    /[\u007f-\u009f\u2028\u2029\ufeff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
