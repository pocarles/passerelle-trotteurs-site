import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

/**
 * News archive, ported off the association's Yapla site before it is retired.
 * Bodies are the original HTML, sanitised to an allowlist of tags at import.
 */
const actualites = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/actualites" }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    /** Optional: derived from `date` in French when absent, so a human adding
        an article only has to write the date once. */
    dateLabel: z.string().optional(),
    source: z.string().optional(),
    image: z.string().optional(),
    /** Optional call to action displayed after the article body. */
    cta: z
      .object({
        text: z.string(),
        accent: z.string().optional(),
        label: z.string(),
        href: z.string(),
        external: z.boolean().default(false),
        note: z.string().optional(),
      })
      .optional(),
    /** Where this article lived on the old site, kept for redirects. */
    legacyUrl: z.string().url().optional(),
  }),
});

/**
 * Horses currently offered by the association.
 *
 * `statut` mirrors the three routes described on /adopter:
 *  - vente            passed through an accredited reconversion structure
 *  - adoption         older or unsound, usually not ridden, adoption fee
 *  - adoption-directe no reconversion programme, one-year provisional contract
 *
 * Entries are removed once a horse is placed; `placed: true` keeps a horse
 * visible but marked, which is useful right after a placement.
 */
const chevaux = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/chevaux" }),
  schema: z.object({
    nom: z.string(),
    statut: z.enum(["vente", "adoption", "adoption-directe"]),
    /** Year of birth. French trotter naming ties the initial to the year. */
    annee: z.number().int().min(1990).max(2100).optional(),
    sexe: z.enum(["hongre", "jument", "entier"]).optional(),
    robe: z.string().optional(),
    taille: z.string().optional(),
    montable: z.boolean().default(false),
    /** Optional public wording when the horse's current riding status needs nuance. */
    montabilite: z.string().optional(),
    /** Accredited structure currently holding the horse. */
    structure: z.string().optional(),
    departement: z.string().optional(),
    /** Optional direct contact for the structure presenting the horse. */
    contactPhone: z.string().optional(),
    contactPhoneDisplay: z.string().optional(),
    contactEmail: z.string().email().optional(),
    contactAddress: z.string().optional(),
    /** Free text ("1 500 €", "frais d'adoption") — never a bare number. */
    participation: z.string().optional(),
    resume: z.string(),
    photos: z
      .array(
        z.object({
          src: z.string(),
          alt: z.string(),
        }),
      )
      .default([]),
    videos: z
      .array(
        z.object({
          src: z.string(),
          title: z.string(),
          poster: z.string().optional(),
          /** MIME type of the file; MP4 when absent. */
          type: z.string().optional(),
        }),
      )
      .default([]),
    placed: z.boolean().default(false),
    draft: z.boolean().default(false),
    updated: z.coerce.date().optional(),
    /**
     * Present only on listings imported from the intranet export
     * (src/content/chevaux/intranet/, written by scripts/annonces/import.mjs,
     * never by hand). Their free texts are plain text, shown escaped. Buyers
     * contact Passerelle, never the structure.
     */
    intranet: z
      .object({
        uuid: z.string().uuid(),
        version: z.string(),
        disciplines: z.array(z.string()).default([]),
        niveauCavalier: z.string().optional(),
        niveauEncadre: z.string().optional(),
        modeDeVie: z.array(z.string()).default([]),
        ferrure: z.string().optional(),
        ferrureOrthopedique: z.boolean().default(false),
        caractere: z.string().optional(),
        travail: z.string().optional(),
      })
      .optional(),
  }),
});

export const collections = { actualites, chevaux };
