/**
 * The intranet import against fixture exports served on this machine.
 * Every horse here is invented. Run with `npm test`.
 */

import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseFrontmatter } from "@astrojs/internal-helpers/frontmatter";
import sharp from "sharp";
import { FeedError, entryFile, feedVersion } from "./feed.mjs";
import { ImportError, checkExport, runImport } from "./import.mjs";

const TOKEN = "t".repeat(40);
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const HAS_FFMPEG = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
const sh = promisify(execFile);

const UUID_A = "0a1b2c3d-1111-4aaa-8bbb-000000000001";
const UUID_B = "0a1b2c3d-2222-4aaa-8bbb-000000000002";
const UUID_C = "9f8e7d6c-3333-4ccc-9ddd-000000000003";

/** A secret only the fixture photo's metadata holds: it must never reach the site. */
const PHOTO_SECRET = "Photographe Fictif 06 11 22 33 44";

// ---------------------------------------------------------------- server

let server;
let base;
let routes;
let requests;

before(async () => {
  server = createServer((request, response) => {
    requests.push(request.url);
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      response.writeHead(401, { "Content-Type": "application/json" }).end('{"erreur":"Jeton manquant ou invalide."}');
      return;
    }
    const route = routes[request.url];
    if (!route) {
      response.writeHead(404).end();
      return;
    }
    if (route.stall) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.write("{");
      return;
    }
    response.writeHead(route.status ?? 200, { "Cache-Control": "private, no-store", ...route.headers });
    response.end(route.body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

/** Temporary folders made by the tests, removed at the end. */
const temporary = [];
const tempDir = async (prefix) => {
  const path = await mkdtemp(join(tmpdir(), prefix));
  temporary.push(path);
  return path;
};

after(async () => {
  server.closeAllConnections?.();
  server.close();
  await Promise.all(temporary.map((path) => rm(path, { recursive: true, force: true })));
});

beforeEach(() => {
  routes = {};
  requests = [];
});

const feedUrl = () => `${base}/annonces/export/v1`;
const mediaUrl = (uuid, id) => `${base}/annonces/export/v1/media/${uuid}/${id}`;

// -------------------------------------------------------------- fixtures

async function photo(seed) {
  return sharp({ create: { width: 320, height: 240, channels: 3, background: { r: 40 + seed * 30, g: 90, b: 60 } } })
    .jpeg()
    .withExif({
      IFD0: { Artist: PHOTO_SECRET, ImageDescription: "Pré de test" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 51/1 24/1", GPSLongitudeRef: "E", GPSLongitude: "2/1 21/1 3/1" },
    })
    .toBuffer();
}

/** A listing exactly as the export writes it, invented horse. */
function listing(uuid, overrides = {}) {
  const value = {
    uuid,
    version: "0000000000000000",
    rubrique: "vente",
    nom: "Écho du Fictif",
    annee_naissance: 2017,
    age: 9,
    sexe: "hongre",
    taille: "1,60 m - 1,65 m",
    departement: "14",
    disciplines: [{ code: "balade", label: "Balade" }, { code: "dressage", label: "Dressage" }],
    prix_ttc: 650,
    devise: "EUR",
    niveau_cavalier: { code: "galop3", label: "Galop 3" },
    niveau_encadre: { code: "galop1", label: "Galop 1" },
    mode_de_vie: [{ code: "pre", label: "Au pré" }],
    ferrure: { code: "anterieurs", label: "Ferré des antérieurs" },
    ferrure_orthopedique: false,
    caractere: "Calme et curieux.\n\nIl aime la compagnie.",
    travail: "Monté en extérieur.\nÀ parfaire : le galop.",
    photos: [{ id: 11, url: mediaUrl(uuid, 11), alt: "x", mime: "image/jpeg" }],
    videos: [],
    publie_le: "2026-11-20T10:00:00Z",
    mis_a_jour_le: "2026-11-25T09:30:00Z",
    ...overrides,
  };
  // Like the intranet: the version changes with the content.
  value.version = createHash("sha256").update(JSON.stringify({ ...value, version: "" })).digest("hex").slice(0, 16);
  return value;
}

function feed(listings, version = feedVersion(listings)) {
  return { schema: "passerelle-annonces/v1", version, annonces: listings };
}

/** Serves a feed and the photos its listings name. */
async function serve(listings, { version } = {}) {
  routes[new URL(feedUrl()).pathname] = { body: JSON.stringify(feed(listings, version)), headers: { "Content-Type": "application/json" } };
  for (const item of listings) {
    for (const media of item.photos) {
      routes[new URL(media.url).pathname] ??= { body: await photo(Number.isInteger(media.id) ? media.id % 5 : 0), headers: { "Content-Type": "image/jpeg" } };
    }
  }
}

/** A throwaway site root: a hand-written horse and the map file. */
async function site() {
  const root = await tempDir("annonces-test-");
  await mkdir(join(root, "src", "content", "chevaux"), { recursive: true });
  await mkdir(join(root, "public", "data"), { recursive: true });
  await writeFile(join(root, "src", "content", "chevaux", "ulysse-fictif.md"), [
    "---", 'nom: "Ulysse Fictif"', 'statut: "vente"', 'resume: "Fiche écrite à la main."', "---", "", "Texte libre.", "",
  ].join("\n"));
  await writeFile(join(root, "public", "data", "departements.geojson"), await readFile(join(REPO, "public", "data", "departements.geojson")));
  return root;
}

const importInto = (root, options = {}) => runImport({ root, url: feedUrl(), token: TOKEN, currentYear: 2026, ...options });

/** Path → content hash and mtime of every file under the root. */
async function snapshot(root) {
  const out = new Map();
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else out.set(relative(root, path).split(sep).join("/"), {
        hash: createHash("sha256").update(await readFile(path)).digest("hex"),
        mtime: (await stat(path)).mtimeMs,
      });
    }
  }
  await walk(root);
  return out;
}

const HAND_WRITTEN = "src/content/chevaux/ulysse-fictif.md";
const entryPath = (root, slug) => join(root, "src", "content", "chevaux", "intranet", `${slug}.md`);
const readEntry = async (root, slug) => parseFrontmatter(await readFile(entryPath(root, slug), "utf8")).frontmatter;
const generated = async (root) => (await readdir(join(root, "src", "content", "chevaux", "intranet")).catch(() => [])).sort();

async function assertUntouched(root, before, run) {
  await assert.rejects(run);
  assert.deepEqual(await snapshot(root), before);
}

// ----------------------------------------------------------------- tests

describe("import des annonces", () => {
  test("ajoute chaque annonce, photos réenregistrées sans métadonnées, sans toucher les fiches écrites à la main", async () => {
    const root = await site();
    const handBefore = (await snapshot(root)).get(HAND_WRITTEN);
    await serve([listing(UUID_A), listing(UUID_B, { nom: "Brise Fictive", sexe: "jument", prix_ttc: null })]);

    const report = await importInto(root);

    assert.equal(report.changed, true);
    assert.deepEqual(report.added.sort(), [UUID_A, UUID_B]);
    assert.deepEqual(await generated(root), ["brise-fictive-0a1b2c3d.md", "echo-du-fictif-0a1b2c3d.md"].sort());
    const a = await readEntry(root, "echo-du-fictif-0a1b2c3d");
    assert.equal(a.slug, "echo-du-fictif-0a1b2c3d");
    assert.equal(a.statut, "vente");
    assert.equal(a.annee, 2017);
    assert.equal(a.departement, "Calvados (14)");
    assert.equal(a.participation, "650 € TTC");
    assert.equal(a.resume, "Disciplines : Balade, Dressage. Niveau du cavalier : Galop 3.");
    assert.deepEqual(a.photos, [{ src: `/media/annonces/${UUID_A}/11.jpg`, alt: "Écho du Fictif — photo 1" }]);
    assert.equal(a.intranet.uuid, UUID_A);
    assert.equal(a.intranet.caractere, "Calme et curieux.\n\nIl aime la compagnie.");
    assert.equal(a.structure, undefined);
    assert.equal(a.contactEmail, undefined);
    assert.equal((await readEntry(root, "brise-fictive-0a1b2c3d")).participation, "Nous contacter");

    const saved = await readFile(join(root, "public", "media", "annonces", UUID_A, "11.jpg"));
    const metadata = await sharp(saved).metadata();
    assert.equal(metadata.format, "jpeg");
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.xmp, undefined);
    assert.equal(saved.includes(Buffer.from("Photographe")), false);
    assert.deepEqual((await snapshot(root)).get(HAND_WRITTEN), handBefore);
  });

  test("une seconde lecture du même export ne modifie aucun fichier", async () => {
    const root = await site();
    await serve([listing(UUID_A), listing(UUID_B, { nom: "Brise Fictive" })]);
    await importInto(root);
    const first = await snapshot(root);

    const report = await importInto(root);

    assert.equal(report.changed, false);
    assert.deepEqual([report.added, report.updated, report.removed], [[], [], []]);
    assert.deepEqual(await snapshot(root), first, "same bytes and same modification times");
  });

  test("met à jour une annonce modifiée et retire la photo qu’elle n’a plus", async () => {
    const root = await site();
    await serve([listing(UUID_A), listing(UUID_B, { nom: "Brise Fictive" })]);
    await importInto(root);
    const changed = listing(UUID_A, { prix_ttc: 700, photos: [{ id: 12, url: mediaUrl(UUID_A, 12), alt: "x", mime: "image/jpeg" }] });
    await serve([changed, listing(UUID_B, { nom: "Brise Fictive" })]);

    const report = await importInto(root);

    assert.deepEqual([report.added, report.updated, report.removed], [[], [UUID_A], []]);
    const entry = await readEntry(root, "echo-du-fictif-0a1b2c3d");
    assert.equal(entry.participation, "700 € TTC");
    assert.equal(entry.intranet.version, changed.version);
    assert.deepEqual(await readdir(join(root, "public", "media", "annonces", UUID_A)), ["12.jpg"]);
  });

  test("retire une annonce qui quitte l’export, avec ses médias", async () => {
    const root = await site();
    await serve([listing(UUID_A), listing(UUID_C, { nom: "Comète Fictive" })]);
    await importInto(root);
    await serve([listing(UUID_A)]);

    const report = await importInto(root);

    assert.deepEqual(report.removed, [UUID_C]);
    assert.deepEqual(await generated(root), ["echo-du-fictif-0a1b2c3d.md"]);
    assert.deepEqual(await readdir(join(root, "public", "media", "annonces")), [UUID_A]);
  });

  test("un export valide sans annonce retire les annonces de l’intranet, pas les fiches écrites à la main", async () => {
    const root = await site();
    await serve([listing(UUID_A)]);
    await importInto(root);
    await serve([]);

    const report = await importInto(root);

    assert.deepEqual(report.removed, [UUID_A]);
    assert.equal(report.version, "e3b0c44298fc1c14");
    assert.deepEqual(await generated(root), []);
    assert.ok((await snapshot(root)).has(HAND_WRITTEN));
  });

  describe("un échec de lecture ne retire jamais les annonces publiées", () => {
    let root;
    let before;
    beforeEach(async () => {
      root = await site();
      await serve([listing(UUID_A)]);
      await importInto(root);
      before = await snapshot(root);
      routes = {};
    });
    const path = () => new URL(feedUrl()).pathname;

    for (const [label, route, message] of [
      ["erreur 500", { status: 500, body: "oops" }, /répondu 500/],
      ["export désactivé (404)", null, /désactivé ou introuvable/],
      ["réponse vide", { body: "" }, /réponse vide/],
      ["JSON invalide", { body: "<html>maintenance</html>" }, /illisible/],
      ["objet vide", { body: "{}" }, /Schéma inattendu/],
      ["liste absente", { body: JSON.stringify({ schema: "passerelle-annonces/v1", version: "e3b0c44298fc1c14" }) }, /Liste des annonces absente/],
    ]) {
      test(label, async () => {
        if (route) routes[path()] = route;
        await assertUntouched(root, before, () => importInto(root));
        await assert.rejects(importInto(root), message);
      });
    }

    test("jeton refusé (401)", async () => {
      await serve([listing(UUID_A)]);
      await assertUntouched(root, before, () => runImport({ root, url: feedUrl(), token: "x".repeat(40) }));
      await assert.rejects(runImport({ root, url: feedUrl(), token: "x".repeat(40) }), /refuse le jeton/);
    });

    test("intranet injoignable", async () => {
      const url = "http://127.0.0.1:9/annonces/export/v1";
      await assertUntouched(root, before, () => runImport({ root, url, token: TOKEN }));
    });

    test("export qui ne finit jamais d’arriver", async () => {
      routes[path()] = { stall: true };
      await assertUntouched(root, before, () => importInto(root, { timeouts: { feed: 300, media: 300 } }));
    });

    test("flux tronqué : la version ne correspond plus au contenu", async () => {
      await serve([listing(UUID_A)], { version: feedVersion([listing(UUID_A), listing(UUID_B)]) });
      await assertUntouched(root, before, () => importInto(root));
      await assert.rejects(importInto(root), /ne correspond pas/);
    });

    test("photo introuvable : rien n’est remplacé", async () => {
      await serve([listing(UUID_A), listing(UUID_B, { nom: "Brise Fictive" })]);
      delete routes[`/annonces/export/v1/media/${UUID_B}/11`];
      await assertUntouched(root, before, () => importInto(root));
      assert.equal((await readdir(root)).includes(".annonces-work"), false, "no scratch folder left");
    });
  });

  describe("une annonce mal formée arrête tout l’import", () => {
    for (const [label, change, message] of [
      ["champ manquant", (item) => { delete item.prix_ttc; }, /champs manquants : prix_ttc/],
      ["mauvais type", (item) => { item.prix_ttc = "650"; }, /prix invalide/],
      ["sexe inconnu", (item) => { item.sexe = "poney"; }, /sexe invalide/],
      ["sans photo", (item) => { item.photos = []; }, /au moins une photo/],
      ["téléphone dans le texte", (item) => { item.caractere = "Appeler le 06 12 34 56 78."; }, /coordonnées/],
      ["e-mail dans le texte", (item) => { item.travail = "Écrire à vendeur.fictif@example.org"; }, /coordonnées/],
      ["lien dans le texte", (item) => { item.travail = "Vidéo sur https://example.org/v"; }, /coordonnées/],
      ["média sur un autre site", (item) => { item.photos[0].url = `https://example.org/annonces/export/v1/media/${UUID_A}/11`; }, /ne vient pas de l’export/],
      ["média d’une autre annonce", (item) => { item.photos[0].url = mediaUrl(UUID_B, 11); }, /ne vient pas de l’export/],
      ["identifiant de fichier piégé", (item) => { item.photos[0].id = "../../etc"; }, /identifiant invalide/],
      ["uuid piégé", (item) => { item.uuid = "../../../src"; }, /uuid invalide/],
    ]) {
      test(label, async () => {
        const root = await site();
        await serve([listing(UUID_C, { nom: "Comète Fictive" })]);
        await importInto(root);
        const before = await snapshot(root);
        const bad = listing(UUID_A);
        change(bad);
        await serve([bad, listing(UUID_C, { nom: "Comète Fictive" })]);
        await assertUntouched(root, before, () => importInto(root));
        await assert.rejects(importInto(root), (error) => error instanceof FeedError && message.test(error.message));
      });
    }
  });

  test("des champs de données personnelles ajoutés par erreur sont ignorés et jamais écrits", async () => {
    const root = await site();
    const leaked = {
      ...listing(UUID_A),
      proprietaire: "Jeanne Inventée",
      email: "jeanne.inventee@example.org",
      telephone: "06 98 76 54 32",
      structure: "Écurie Imaginaire",
      adresse: "12 chemin du Nulle-Part, 14000 Caen",
    };
    await serve([leaked]);

    const report = await importInto(root);

    assert.equal(report.changed, true);
    assert.equal(report.warnings.length, 1);
    assert.match(report.warnings[0], /proprietaire, email, telephone, structure, adresse/);
    assert.equal(/Jeanne|example\.org|98 76|Imaginaire|Nulle-Part/.test(report.warnings[0]), false, "warning names keys, never values");
    const written = await readFile(entryPath(root, "echo-du-fictif-0a1b2c3d"), "utf8");
    for (const value of ["Jeanne", "jeanne.inventee", "06 98 76 54 32", "Écurie Imaginaire", "Nulle-Part"]) {
      assert.equal(written.includes(value), false, `${value} must not be written`);
    }
    assert.equal((await readEntry(root, "echo-du-fictif-0a1b2c3d")).structure, undefined);
  });

  test("annonce minimale : les champs vides sont omis", async () => {
    const root = await site();
    await serve([listing(UUID_A, {
      annee_naissance: null, age: null, sexe: null, taille: null, departement: null, disciplines: [], prix_ttc: null,
      niveau_cavalier: null, niveau_encadre: null, mode_de_vie: [], ferrure: null, caractere: null, travail: null,
      publie_le: null,
    })]);
    await importInto(root);
    const entry = await readEntry(root, "echo-du-fictif-0a1b2c3d");
    for (const key of ["annee", "sexe", "taille", "departement"]) assert.equal(Object.hasOwn(entry, key), false, key);
    assert.equal(entry.participation, "Nous contacter");
    assert.equal(entry.resume, "Trotteur Français proposé à la vente par une structure du réseau Passerelle.");
    assert.equal(Object.hasOwn(entry.intranet, "caractere"), false);
  });

  test("refuse d’écrire si son dossier contient un fichier qu’il n’a pas écrit", async () => {
    const root = await site();
    await mkdir(join(root, "src", "content", "chevaux", "intranet"), { recursive: true });
    await writeFile(join(root, "src", "content", "chevaux", "intranet", "a-la-main.md"), "---\nnom: \"X\"\n---\n");
    await serve([listing(UUID_A)]);
    const before = await snapshot(root);
    await assertUntouched(root, before, () => importInto(root));
    await assert.rejects(importInto(root), /n’a pas été écrit par l’import/);
  });

  test("refuse une adresse déjà prise par une fiche écrite à la main", async () => {
    const root = await site();
    await writeFile(join(root, "src", "content", "chevaux", "echo-du-fictif-0a1b2c3d.md"), "---\nnom: \"X\"\n---\n");
    await serve([listing(UUID_A)]);
    await assert.rejects(importInto(root), (error) => error instanceof ImportError && /déjà prise/.test(error.message));
    assert.deepEqual(await generated(root), []);
  });

  test("télécharge les médias depuis l’adresse de l’export, même si le lien est écrit en http", async () => {
    const root = await site();
    const item = listing(UUID_A);
    item.photos[0].url = item.photos[0].url.replace(/^http:\/\/127\.0\.0\.1:\d+/, "http://127.0.0.1:1");
    await serve([item]);
    routes[`/annonces/export/v1/media/${UUID_A}/11`] = { body: await photo(1), headers: { "Content-Type": "image/jpeg" } };
    await importInto(root);
    assert.ok(requests.includes(`/annonces/export/v1/media/${UUID_A}/11`), "fetched from the export's own address");
  });

  test("télécharge par l’adresse de l’export les médias que l’intranet désigne sous son propre nom", async () => {
    const root = await site();
    const item = listing(UUID_A);
    item.photos[0].url = `https://intranet.passerelle-trotteurs.fr/annonces/export/v1/media/${UUID_A}/11`;
    await serve([item]);
    await importInto(root);
    assert.ok(requests.includes(`/annonces/export/v1/media/${UUID_A}/11`), "fetched from the export's own address");
  });

  test("refuse une adresse d’export sans https", async () => {
    await assert.rejects(runImport({ root: await site(), url: "http://intranet.example.org/annonces/export/v1", token: TOKEN }), /https/);
  });

  test("--check lit et vérifie l’export sans rien écrire", async () => {
    await serve([listing(UUID_A)]);
    const result = await checkExport({ url: feedUrl(), token: TOKEN, currentYear: 2026 });
    assert.equal(result.listings, 1);
    assert.match(result.fingerprint, /^[0-9a-f]{16}$/);
    await serve([listing(UUID_A, { mis_a_jour_le: "2026-11-26T09:30:00Z" })]);
    const later = await checkExport({ url: feedUrl(), token: TOKEN, currentYear: 2026 });
    assert.notEqual(later.fingerprint, result.fingerprint, "any change in the export changes the fingerprint");
  });

  describe("--check quand l’intranet redémarre", () => {
    const answers = (...statuses) => {
      const seen = { calls: 0, retries: [] };
      const body = JSON.stringify(feed([listing(UUID_A)]));
      const fetchImpl = async () => {
        const status = statuses[Math.min(seen.calls, statuses.length - 1)];
        seen.calls += 1;
        if (status === "down") throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
        return new Response(status === 200 ? body : "", { status });
      };
      const check = () => checkExport({
        url: feedUrl(), token: TOKEN, currentYear: 2026, fetchImpl,
        retryDelays: [1, 2, 3], onRetry: (error, delay) => seen.retries.push(delay),
      });
      return { seen, check };
    };

    test("réessaie après un 404, un 502 ou une connexion refusée, puis réussit", async () => {
      const { seen, check } = answers(404, 502, "down", 200);
      assert.equal((await check()).listings, 1);
      assert.deepEqual(seen, { calls: 4, retries: [1, 2, 3] });
    });

    test("échoue après trois nouveaux essais si l’export reste introuvable", async () => {
      const { seen, check } = answers(404);
      await assert.rejects(check, /404/);
      assert.equal(seen.calls, 4);
    });

    test("ne réessaie pas quand le jeton est refusé", async () => {
      const { seen, check } = answers(401);
      await assert.rejects(check, /401/);
      assert.equal(seen.calls, 1);
    });

    test("ne réessaie pas quand l’export est mal formé", async () => {
      let calls = 0;
      const fetchImpl = async () => {
        calls += 1;
        return new Response("{");
      };
      await assert.rejects(checkExport({ url: feedUrl(), token: TOKEN, fetchImpl, retryDelays: [1] }), /JSON invalide/);
      assert.equal(calls, 1);
    });
  });

  describe("vidéos", { skip: HAS_FFMPEG ? false : "ffmpeg et ffprobe absents de cette machine" }, () => {
    let video;
    before(async () => {
      const work = await tempDir("annonces-video-");
      const raw = join(work, "raw.mov");
      await sh("ffmpeg", [
        "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=1:size=64x48:rate=10",
        "-f", "lavfi", "-i", "sine=duration=1",
        "-metadata", "title=Tournage Fictif", "-metadata", "location=+48.8566+002.3522/",
        "-metadata:s:v:0", "title=Piste Fictive", "-metadata:s:a:0", "handler_name=Jeanne Inventee",
        "-c:v", "mpeg4", "-c:a", "aac", "-shortest", raw,
      ]);
      video = await readFile(raw);
      await rm(work, { recursive: true });
    });

    test("métadonnées retirées, MOV publié en MP4, même résultat à chaque lecture", async () => {
      const root = await site();
      const item = listing(UUID_A, { videos: [{ id: 21, url: mediaUrl(UUID_A, 21), mime: "video/quicktime", taille_octets: video.length }] });
      await serve([item]);
      routes[`/annonces/export/v1/media/${UUID_A}/21`] = { body: video, headers: { "Content-Type": "video/quicktime" } };

      await importInto(root);
      const file = join(root, "public", "media", "annonces", UUID_A, "21.mp4");
      const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format_tags:stream_tags", "-of", "json", file], { encoding: "utf8" });
      assert.equal(/Fictif|Fictive|48\.8566|Jeanne/.test(probe), false, probe);
      assert.equal((await readFile(file)).includes(Buffer.from("Fictif")), false);
      const entry = await readEntry(root, "echo-du-fictif-0a1b2c3d");
      assert.deepEqual(entry.videos, [{ src: `/media/annonces/${UUID_A}/21.mp4`, title: "Écho du Fictif en vidéo", type: "video/mp4" }]);

      const first = await snapshot(root);
      assert.equal((await importInto(root)).changed, false);
      assert.deepEqual(await snapshot(root), first);
    });

    test("une vidéo de plus de 25 Mio n’est pas publiée, l’annonce si", async () => {
      const root = await site();
      const item = listing(UUID_A, { videos: [{ id: 22, url: mediaUrl(UUID_A, 22), mime: "video/mp4", taille_octets: 26 * 1024 * 1024 }] });
      await serve([item]);

      const report = await importInto(root);

      assert.match(report.warnings.join(" "), /non publiée/);
      assert.equal(requests.some((url) => url.endsWith("/22")), false, "not even downloaded");
      assert.deepEqual((await readEntry(root, "echo-du-fictif-0a1b2c3d")).videos, []);
    });

    test("une vidéo illisible ou d’un format inconnu n’est pas publiée, sans bloquer les annonces", async () => {
      const root = await site();
      const item = listing(UUID_A, { videos: [
        { id: 23, url: mediaUrl(UUID_A, 23), mime: "video/mp4", taille_octets: 9 },
        { id: 24, url: mediaUrl(UUID_A, 24), mime: "video/x-msvideo", taille_octets: 9 },
      ] });
      await serve([item, listing(UUID_C, { nom: "Comète Fictive" })]);
      routes[`/annonces/export/v1/media/${UUID_A}/23`] = { body: "pas vidéo" };

      const report = await importInto(root);

      assert.match(report.warnings.join(" "), /23 non publiée : fichier illisible/);
      assert.match(report.warnings.join(" "), /24 non publiée : format non pris en charge/);
      assert.deepEqual((await readEntry(root, "echo-du-fictif-0a1b2c3d")).videos, []);
      assert.deepEqual(await readdir(join(root, "public", "media", "annonces", UUID_A)), ["11.jpg"]);
      assert.equal((await generated(root)).length, 2);
    });

    test("sans ffmpeg, une vidéo arrête l’import : jamais de vidéo publiée sans nettoyage", async () => {
      const root = await site();
      const item = listing(UUID_A, { videos: [{ id: 21, url: mediaUrl(UUID_A, 21), mime: "video/quicktime", taille_octets: video.length }] });
      await serve([item]);
      routes[`/annonces/export/v1/media/${UUID_A}/21`] = { body: video };
      await assert.rejects(importInto(root, { ffmpeg: "ffmpeg-absent", ffprobe: "ffprobe-absent" }), /ffmpeg et ffprobe sont nécessaires/);
      assert.deepEqual(await generated(root), []);
    });
  });
});

describe("format des fiches", () => {
  test("les textes difficiles se relisent à l’identique avec le lecteur d’Astro", () => {
    const tricky = "Guillemets \" et \\ : # pas un commentaire\n---\n<script>alert(1)</script> fin\u0085﻿";
    const data = { slug: "x-0a1b2c3d", nom: tricky, resume: "a: b", photos: [{ src: "/a.jpg", alt: tricky }], intranet: { uuid: UUID_A, version: "0123456789abcdef", modeDeVie: [], caractere: tricky } };
    assert.deepEqual(parseFrontmatter(entryFile(data)).frontmatter, data);
  });
});

describe("ligne de commande", () => {
  const cli = (env) => spawnSync(process.execPath, [join(REPO, "scripts", "annonces", "import.mjs")], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });

  test("sans jeton : import désactivé, rien n’est modifié", () => {
    const result = cli({});
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /import désactivé/);
  });

  test("déploiement manuel sans jeton : refusé, sauf choix explicite", () => {
    assert.equal(cli({ INTRANET_ANNONCES_REQUIRED: "1" }).status, 1);
    assert.equal(cli({ INTRANET_ANNONCES_REQUIRED: "1", INTRANET_ANNONCES: "off" }).status, 0);
  });

  test("--check donne l’empreinte au workflow planifié, calculée sur la réponse exacte", async () => {
    const item = listing(UUID_A);
    // Version computed here, independently of the code under test.
    const version = createHash("sha256").update(`${UUID_A}:${item.version}`).digest("hex").slice(0, 16);
    const body = JSON.stringify({ schema: "passerelle-annonces/v1", version, annonces: [item] });
    routes["/annonces/export/v1"] = { body };
    const out = join(await tempDir("annonces-out-"), "github-output");
    const result = await new Promise((resolve) => {
      const child = execFile(process.execPath, [join(REPO, "scripts", "annonces", "import.mjs"), "--check"], {
        env: { PATH: process.env.PATH, INTRANET_ANNONCES_TOKEN: TOKEN, INTRANET_ANNONCES_URL: feedUrl(), GITHUB_OUTPUT: out },
      }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }));
      child.stdin?.end();
    });
    assert.equal(result.code, 0, result.stderr);
    const fingerprint = createHash("sha256").update(body).digest("hex").slice(0, 16);
    assert.equal(await readFile(out, "utf8"), `fingerprint=${fingerprint}\n`);
  });

  test("jeton trop court : échec", () => {
    const result = cli({ INTRANET_ANNONCES_TOKEN: "court" });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.includes("court"), false, "the token is never printed");
  });
});
