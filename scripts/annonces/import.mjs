#!/usr/bin/env node
/**
 * Imports the horses approved for sale in the intranet into the site.
 *
 *   INTRANET_ANNONCES_TOKEN=… node scripts/annonces/import.mjs
 *   INTRANET_ANNONCES_TOKEN=… node scripts/annonces/import.mjs --check
 *
 * Runs before every `npm run build` (npm `prebuild`). Without the token the
 * import is off: it says so and changes nothing. With the token it reads the
 * whole export, checks it, downloads and cleans every photo and video, and
 * only then replaces the folders it owns:
 *
 *   src/content/chevaux/intranet/   one entry per listing (gitignored)
 *   public/media/annonces/          its photos and videos (gitignored)
 *
 * Hand-written horses (src/content/chevaux/*.md) are never written. Any
 * failure (intranet down, wrong token, broken export) exits with code 1 and
 * leaves the previous listings exactly as they were: in CI the build stops,
 * so the site online keeps the last good set.
 *
 * `--check` reads and checks the export without writing anything, and gives
 * its fingerprint (SHA-256 of the response): the scheduled check rebuilds the
 * site only when it differs from the last deploy's. An intranet that does not
 * answer properly, as during the seconds of a release, is asked again up to
 * three times, 30 seconds apart, before the check fails. A refused token or a
 * broken export fails at once.
 *
 * `INTRANET_ANNONCES_REQUIRED=1` (set by `npm run deploy`) refuses to go on
 * without the token, so a manual deploy never publishes the site without its
 * listings by mistake; `INTRANET_ANNONCES=off` is the deliberate way to do it.
 */

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  FeedError,
  GENERATED_MARK,
  MAX_VIDEO_BYTES,
  checkFeed,
  entryData,
  entryFile,
  slugOf,
} from "./feed.mjs";

// The intranet's export, through a Cloudflare tunnel: some GitHub Actions
// machines cannot reach the intranet's server directly (README, « Annonces de
// l'intranet »).
export const DEFAULT_URL = "https://passerelle-annonces.pocarles.com/annonces/export/v1";

const run = promisify(execFile);
const TIMEOUTS = { feed: 30_000, media: 120_000 };
/** Waits of `--check` before asking again; with the 30 s timeouts, 3.5 min at most (annonces.yml allows 5). */
const RETRY_DELAYS = [30_000, 30_000, 30_000];
const MAX_FEED_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MEDIA_FILE = /^\d+\.(jpg|mp4|webm)$/;

/** Where the importer writes, relative to the site root. */
export const PATHS = {
  content: join("src", "content", "chevaux", "intranet"),
  media: join("public", "media", "annonces"),
  handWritten: join("src", "content", "chevaux"),
  geojson: join("public", "data", "departements.geojson"),
  work: ".annonces-work",
};

export class ImportError extends Error {}

/** No proper answer from the intranet: it may be restarting. */
class UnavailableError extends ImportError {}

/**
 * Reads and checks the whole export, writes nothing. While the intranet gives
 * no proper answer, asks again after each of `retryDelays` (none by default).
 */
export async function checkExport({
  url,
  token,
  fetchImpl = fetch,
  currentYear = new Date().getUTCFullYear(),
  timeouts = TIMEOUTS,
  retryDelays = [],
  onRetry = () => {},
}) {
  let answer;
  for (let attempt = 0; !answer; attempt += 1) {
    try {
      answer = await fetchFeed({ url, token, fetchImpl, timeout: timeouts.feed });
    } catch (error) {
      if (!(error instanceof UnavailableError) || attempt >= retryDelays.length) throw error;
      onRetry(error, retryDelays[attempt]);
      await sleep(retryDelays[attempt]);
    }
  }
  const { feed, fingerprint } = answer;
  const { version, listings, warnings } = checkFeed(feed, url, currentYear);
  return { version, fingerprint, listings: listings.length, warnings };
}

/**
 * One full import. Returns what changed; throws ImportError or FeedError
 * without touching the live folders.
 */
export async function runImport({
  root,
  url,
  token,
  fetchImpl = fetch,
  ffmpeg = "ffmpeg",
  ffprobe = "ffprobe",
  currentYear = new Date().getUTCFullYear(),
  timeouts = TIMEOUTS,
}) {
  const live = { content: join(root, PATHS.content), media: join(root, PATHS.media) };
  const previous = await readOwnFolders(live);
  const { feed, fingerprint } = await fetchFeed({ url, token, fetchImpl, timeout: timeouts.feed });
  const { version, listings, warnings } = checkFeed(feed, url, currentYear);
  await refuseCollisions(root, listings);
  const names = await departementNames(root);

  // Leftovers of an interrupted run are the importer's own scratch files.
  const workRoot = join(root, PATHS.work);
  await rm(workRoot, { recursive: true, force: true });
  const work = join(workRoot, randomUUID());
  const staged = { content: join(work, "content"), media: join(work, "media") };
  await mkdir(staged.content, { recursive: true });
  await mkdir(staged.media, { recursive: true });
  try {
    let sharp;
    for (const listing of listings) {
      const folder = join(staged.media, listing.uuid);
      await mkdir(folder, { recursive: true });
      const photos = [];
      for (const photo of listing.photos) {
        sharp ??= (await import("sharp")).default;
        const bytes = await download({ url: photo.url, token, fetchImpl, limit: MAX_PHOTO_BYTES, timeout: timeouts.media });
        if (bytes === null) throw new ImportError(`Photo ${photo.id} de ${listing.uuid} : plus de 20 Mo.`);
        await writeFile(join(folder, `${photo.id}.jpg`), await cleanPhoto(sharp, bytes, `${listing.uuid}/${photo.id}`));
        photos.push(`/media/annonces/${listing.uuid}/${photo.id}.jpg`);
      }
      const videos = [];
      for (const video of listing.videos) {
        // A video problem never blocks the feed: the listing (and every other
        // change, such as a horse withdrawn after its sale) still goes out.
        const skip = (reason) => warnings.push(`Vidéo ${listing.uuid}/${video.id} non publiée : ${reason}.`);
        if (!video.kind) {
          skip("format non pris en charge");
          continue;
        }
        if (video.size > MAX_VIDEO_BYTES) {
          skip("plus de 25 Mio (limite de l’hébergeur)");
          continue;
        }
        const bytes = await download({ url: video.url, token, fetchImpl, limit: MAX_VIDEO_BYTES, timeout: timeouts.media });
        if (bytes === null) {
          skip("plus de 25 Mio (limite de l’hébergeur)");
          continue;
        }
        const name = `${video.id}.${video.kind.extension}`;
        const target = join(folder, name);
        if (!(await cleanVideo({ bytes, target, work, extension: video.kind.extension, ffmpeg, ffprobe }))) {
          skip("fichier illisible, ses métadonnées ne peuvent pas être retirées");
          continue;
        }
        if ((await stat(target)).size > MAX_VIDEO_BYTES) {
          await rm(target);
          skip("plus de 25 Mio (limite de l’hébergeur)");
          continue;
        }
        videos.push({ src: `/media/annonces/${listing.uuid}/${name}`, type: video.kind.type });
      }
      const data = entryData(listing, { photos, videos }, names);
      await writeFile(join(staged.content, `${data.slug}.md`), entryFile(data));
    }

    const next = { content: await digestTree(staged.content), media: await digestTree(staged.media) };
    const report = { ...summarize(previous, listings, version, warnings), fingerprint };
    if (sameTree(next.content, previous.content) && sameTree(next.media, previous.media)) {
      return { ...report, changed: false };
    }
    await swap(live, staged, work);
    return { ...report, changed: true };
  } finally {
    await rm(workRoot, { recursive: true, force: true });
  }
}

/**
 * GET the export. Every refusal says what to check, never the token.
 */
async function fetchFeed({ url, token, fetchImpl, timeout }) {
  checkUrl(url);
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new UnavailableError(`L’intranet ne répond pas (${error.cause?.code ?? error.name}).`);
  }
  if (response.status === 401) {
    throw new ImportError("L’intranet refuse le jeton (401) : vérifier le secret INTRANET_ANNONCES_TOKEN.");
  }
  if (response.status === 404) {
    throw new UnavailableError("L’export des annonces est désactivé ou introuvable (404).");
  }
  if (response.status !== 200) {
    throw new UnavailableError(`L’export a répondu ${response.status}.`);
  }
  const bytes = await readCapped(response, MAX_FEED_BYTES, "L’export");
  if (bytes === null) throw new ImportError("L’export dépasse 5 Mo.");
  const text = bytes.toString("utf8");
  if (text.trim() === "") throw new ImportError("L’export a renvoyé une réponse vide.");
  let feed;
  try {
    feed = JSON.parse(text);
  } catch {
    throw new ImportError("L’export a renvoyé une réponse illisible (JSON invalide).");
  }
  return { feed, fingerprint: createHash("sha256").update(bytes).digest("hex").slice(0, 16) };
}

/** HTTPS only, except a server on this machine (tests, local proofs). */
function checkUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new ImportError("INTRANET_ANNONCES_URL n’est pas une adresse valide.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) {
    throw new ImportError("L’adresse de l’export doit être en https.");
  }
  if (parsed.username || parsed.password) {
    throw new ImportError("L’adresse de l’export ne doit pas contenir d’identifiants.");
  }
}

/** One media file with the token; null when it is larger than `limit`. */
async function download({ url, token, fetchImpl, limit, timeout }) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new ImportError(`Média ${new URL(url).pathname} : pas de réponse (${error.cause?.code ?? error.name}).`);
  }
  if (response.status !== 200) {
    throw new ImportError(`Média ${new URL(url).pathname} : réponse ${response.status}.`);
  }
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel();
    return null;
  }
  return readCapped(response, limit, `Média ${new URL(url).pathname}`);
}

/** The body, or null past `limit` bytes; a stalled transfer ends with the request's timeout. */
async function readCapped(response, limit, label) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      if (size > limit) {
        await response.body.cancel().catch(() => {});
        return null;
      }
      chunks.push(chunk);
    }
  } catch (error) {
    throw new UnavailableError(`${label} : transfert interrompu (${error.cause?.code ?? error.name}).`);
  }
  return Buffer.concat(chunks);
}

/**
 * A new JPEG drawn from the pixels: no EXIF, GPS, XMP or ICC block survives.
 */
async function cleanPhoto(sharp, bytes, label) {
  try {
    const image = sharp(bytes, { failOn: "error", limitInputPixels: 50_000_000 });
    const { format } = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(format)) throw new Error(`format ${format}`);
    return await image
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch (error) {
    throw new ImportError(`Photo ${label} illisible (${error.message}).`);
  }
}

/**
 * Copies the video streams into a new file without any metadata, chapter,
 * data or subtitle track. Same input, same bytes. False when the file cannot
 * be read; throws when ffmpeg itself is missing (never publish uncleaned).
 */
async function cleanVideo({ bytes, target, work, extension, ffmpeg, ffprobe }) {
  const raw = join(work, `raw-${randomUUID()}`);
  await writeFile(raw, bytes);
  try {
    const { stdout } = await run(ffprobe, [
      "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", raw,
    ], { timeout: 60_000 });
    const codec = stdout.trim();
    if (!codec) return false;
    const args = [
      "-v", "error", "-y", "-i", raw,
      "-map", "0:v:0", "-map", "0:a?", "-dn", "-sn",
      "-map_metadata", "-1", "-map_chapters", "-1",
      "-c", "copy", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact",
    ];
    if (extension === "mp4") {
      // Safari plays HEVC in MP4 only with this tag; faststart lets playback begin before the end loads.
      if (codec === "hevc") args.push("-tag:v", "hvc1");
      args.push("-movflags", "+faststart", "-f", "mp4");
    }
    else {
      args.push("-f", "webm");
    }
    await run(ffmpeg, [...args, target], { timeout: 300_000 });
    return true;
  } catch (error) {
    await rm(target, { force: true });
    if (error.code === "ENOENT") {
      throw new ImportError("ffmpeg et ffprobe sont nécessaires pour publier les vidéos.");
    }
    return false;
  } finally {
    await rm(raw, { force: true });
  }
}

/**
 * What the importer wrote last time, after checking that its folders hold
 * nothing else: a file it did not write stops the import untouched.
 */
async function readOwnFolders(live) {
  const uuids = new Map();
  for (const entry of await entries(live.content)) {
    if (entry.name.startsWith(".")) continue;
    const path = join(live.content, entry.name);
    const text = entry.isFile() && entry.name.endsWith(".md") ? await readFile(path, "utf8") : "";
    const uuid = text.match(/^ {2}uuid: "([0-9a-f-]{36})"$/m)?.[1];
    const version = text.match(/^ {2}version: "([0-9a-f]{16})"$/m)?.[1];
    if (!text.startsWith(`---\n${GENERATED_MARK}\n`) || !uuid || !version) {
      throw new ImportError(`${relative(dirname(dirname(live.content)), path)} n’a pas été écrit par l’import : le déplacer hors de ce dossier.`);
    }
    uuids.set(uuid, version);
  }
  for (const folder of await entries(live.media)) {
    if (folder.name.startsWith(".")) continue;
    const valid = folder.isDirectory() && UUID.test(folder.name)
      && (await entries(join(live.media, folder.name))).every((file) => file.name.startsWith(".") || (file.isFile() && MEDIA_FILE.test(file.name)));
    if (!valid) {
      throw new ImportError(`public/media/annonces/${folder.name} n’a pas été écrit par l’import : le déplacer hors de ce dossier.`);
    }
  }
  return { uuids, content: await digestTree(live.content), media: await digestTree(live.media) };
}

/** A listing's address must not be a hand-written horse's. */
async function refuseCollisions(root, listings) {
  const taken = new Set();
  for (const entry of await entries(join(root, PATHS.handWritten))) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    taken.add(entry.name.slice(0, -3).toLowerCase());
    const slug = (await readFile(join(root, PATHS.handWritten, entry.name), "utf8")).match(/^slug:\s*["']?([^"'\n]+)/m)?.[1];
    if (slug) taken.add(slug.trim().toLowerCase());
  }
  const mine = new Set();
  for (const listing of listings) {
    const slug = slugOf(listing);
    if (taken.has(slug) || mine.has(slug)) {
      throw new ImportError(`L’adresse /adopter/${slug}/ est déjà prise.`);
    }
    mine.add(slug);
  }
}

/** Département names by code, from the map file the network map uses. */
async function departementNames(root) {
  const geojson = JSON.parse(await readFile(join(root, PATHS.geojson), "utf8"));
  return Object.fromEntries(geojson.features.map((feature) => [feature.properties.code, feature.properties.nom]));
}

/**
 * Puts the staged folders in place of the live ones. If the second move
 * fails, the first is undone, so the site never mixes two imports.
 */
async function swap(live, staged, work) {
  const old = { content: join(work, "old-content"), media: join(work, "old-media") };
  const moved = [];
  try {
    for (const key of ["content", "media"]) {
      await mkdir(dirname(live[key]), { recursive: true });
      if (await exists(live[key])) {
        await rename(live[key], old[key]);
        moved.push(["old", key]);
      }
      await rename(staged[key], live[key]);
      moved.push(["new", key]);
    }
  } catch (error) {
    for (const [kind, key] of moved.reverse()) {
      if (kind === "new") await rename(live[key], staged[key]).catch(() => {});
      else await rename(old[key], live[key]).catch(() => {});
    }
    throw new ImportError(`Remplacement des annonces impossible (${error.code ?? error.message}) : rien n’a changé.`);
  }
}

function summarize(previous, listings, version, warnings) {
  const now = new Map(listings.map((listing) => [listing.uuid, listing.version]));
  return {
    version,
    listings: listings.length,
    added: [...now.keys()].filter((uuid) => !previous.uuids.has(uuid)),
    updated: [...now.keys()].filter((uuid) => previous.uuids.has(uuid) && previous.uuids.get(uuid) !== now.get(uuid)),
    removed: [...previous.uuids.keys()].filter((uuid) => !now.has(uuid)),
    warnings,
  };
}

/** Relative path → SHA-256 of every file below `directory`. */
async function digestTree(directory, base = directory, out = new Map()) {
  for (const entry of await entries(directory)) {
    if (entry.name.startsWith(".")) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await digestTree(path, base, out);
    else out.set(relative(base, path).split(sep).join("/"), createHash("sha256").update(await readFile(path)).digest("hex"));
  }
  return out;
}

function sameTree(a, b) {
  return a.size === b.size && [...a].every(([path, hash]) => b.get(path) === hash);
}

async function entries(directory) {
  try {
    return (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function exists(path) {
  return stat(path).then(() => true, () => false);
}

async function output(values) {
  if (!process.env.GITHUB_OUTPUT) return;
  await appendFile(process.env.GITHUB_OUTPUT, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(""));
}

async function main() {
  const checkOnly = process.argv.includes("--check");
  const token = (process.env.INTRANET_ANNONCES_TOKEN ?? "").trim();
  const url = (process.env.INTRANET_ANNONCES_URL ?? "").trim() || DEFAULT_URL;
  const annotate = process.env.GITHUB_ACTIONS === "true";
  const warn = (warning) => console.log(annotate ? `::warning title=Annonces de l’intranet::${warning}` : `Attention : ${warning}`);
  if (!token) {
    if (process.env.INTRANET_ANNONCES_REQUIRED === "1" && process.env.INTRANET_ANNONCES !== "off") {
      throw new ImportError(
        "INTRANET_ANNONCES_TOKEN absent : ce déploiement publierait le site sans les annonces de l’intranet. "
        + "Fournir le jeton, ou INTRANET_ANNONCES=off pour le faire exprès.",
      );
    }
    console.log("Annonces de l’intranet : import désactivé (INTRANET_ANNONCES_TOKEN absent), rien n’est modifié.");
    await output({ fingerprint: "off" });
    return;
  }
  if (token.length < 32 || /\s/.test(token)) {
    throw new ImportError("INTRANET_ANNONCES_TOKEN est invalide (32 caractères au moins, sans espace).");
  }
  if (checkOnly) {
    const result = await checkExport({
      url,
      token,
      retryDelays: RETRY_DELAYS,
      onRetry: (error, delay) => console.log(`${error.message} Nouvel essai dans ${delay / 1000} s.`),
    });
    result.warnings.forEach(warn);
    console.log(`Annonces de l’intranet : export valide, ${result.listings} annonce(s), empreinte ${result.fingerprint}.`);
    await output({ fingerprint: result.fingerprint });
    return;
  }
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const report = await runImport({ root, url, token });
  report.warnings.forEach(warn);
  console.log([
    `Annonces de l’intranet : ${report.listings} en ligne (empreinte ${report.fingerprint}).`,
    report.changed
      ? `${report.added.length} ajoutée(s), ${report.updated.length} modifiée(s), ${report.removed.length} retirée(s).`
      : "Aucun changement : aucun fichier modifié.",
  ].join(" "));
  await output({ fingerprint: report.fingerprint });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    const known = error instanceof ImportError || error instanceof FeedError;
    const message = known ? error.message : `Erreur inattendue : ${error.message}`;
    console.error(process.env.GITHUB_ACTIONS === "true"
      ? `::error title=Annonces de l’intranet::${message} Les annonces déjà publiées restent en ligne.`
      : `${message}\nLes annonces déjà importées n’ont pas été modifiées.`);
    process.exit(1);
  });
}
