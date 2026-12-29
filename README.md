# Passerelle — site public

[![Deploy](https://github.com/pocarles/passerelle-trotteurs-site/actions/workflows/deploy.yml/badge.svg)](https://github.com/pocarles/passerelle-trotteurs-site/actions/workflows/deploy.yml)

Refonte du site public de l'[Association Passerelle](https://www.passerelle-trotteurs.fr),
association loi 1901 reconnue d'intérêt général, dédiée à la reconversion et à la
protection à vie des Trotteurs Français.

Site statique **Astro**, déployé sur **Cloudflare Pages**.

**Mise à jour du contenu par l'association :** [docs/GUIDE.md](docs/GUIDE.md).

## Démarrer

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # génère dist/
npm run preview
```

## Structure

```
src/
  data/site.ts        contenu et chiffres — à modifier ici, pas dans le markup
  layouts/Base.astro  <head>, header, footer, SEO
  components/         Header, Footer, Icon
  pages/index.astro   page d'accueil (sections + styles scopés)
  styles/global.css   design system (couleurs, typo, boutons)
public/
  fonts/              Fraunces + Inter auto-hébergées (pas de CDN Google — RGPD)
  media/              photographies de l'association
```

## Design system

Couleurs dérivées du logo de l'association (`#bad688` vert de marque,
`#373736` encre) :

| Token | Valeur | Usage |
| --- | --- | --- |
| `--cream` | `#f7f4ec` | fond de page |
| `--forest` | `#1f3d2b` | bandeau chiffres |
| `--forest-deep` | `#16301f` | section contrat, pied de page |
| `--moss` | `#55702c` | liens, sur-titres (contraste AA sur crème) |
| `--sage` | `#bad688` | accents sur fond sombre uniquement |

Typographie : **Fraunces** (display, sérif variable) + **Inter** (texte).

`--moss-mid` (`#6e8b3d`) n'atteint pas AA en petit corps : réservé aux grands
titres et aux éléments décoratifs.

## Chiffres affichés

Tous sourcés depuis les publications de l'association et centralisés dans
`src/data/site.ts` :

- **2020** — création (décembre 2020)
- **22** — structures accréditées (annuaire du réseau)
- **10–15** — chevaux confiés par semaine
- **6** — protections à vie du contrat Passerelle

## Photographies

Les images de `public/media/` proviennent des publications de l'association
(site actuel et réseaux sociaux). Elles sont en définition limitée pour un usage
plein écran : `hero-jump.jpg` fait 953×953 px et est agrandi dans la bannière.

**Une série photo dédiée en haute définition est le principal levier restant
pour la qualité visuelle du site.**

## Déploiement — Cloudflare Pages

Projet : **passerelle-trotteurs-site**
Préproduction : <https://passerelle-trotteurs-site.pages.dev>

Déploiement manuel depuis la machine :

```bash
npm run deploy
```

### Déploiement automatique

`.github/workflows/deploy.yml` déploie à chaque push sur `main`, et crée un
déploiement de prévisualisation (URL dédiée) pour chaque pull request.

Secrets du dépôt GitHub :

| Secret | Valeur |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | déjà renseigné |
| `CLOUDFLARE_API_TOKEN` | déjà renseigné |
| `INTRANET_ANNONCES_TOKEN` | jeton de l'export des annonces de l'intranet (voir « Annonces de l'intranet ») |

Pour renouveler le jeton : le créer sur
<https://dash.cloudflare.com/profile/api-tokens> en jeton personnalisé avec la
seule permission `Account → Cloudflare Pages → Edit`, limitée au compte
concerné, puis :

```bash
gh secret set CLOUDFLARE_API_TOKEN --repo pocarles/passerelle-trotteurs-site
```

**Pourquoi pas l'intégration Git native de Cloudflare ?** Elle ne peut pas être
ajoutée à un projet Pages existant : le tableau de bord ne la propose qu'à la
création du projet. La brancher imposerait de supprimer le projet actuel et
d'en recréer un depuis le dépôt GitHub, en libérant puis en reprenant le
sous-domaine `passerelle-trotteurs-site.pages.dev`. Le workflow GitHub Actions
donne le même résultat sans cette manipulation.

| Réglage | Valeur |
| --- | --- |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | 22 (voir `.node-version`) |

### En-têtes HTTP

`public/_headers` applique une Content-Security-Policy stricte
(`script-src 'self'` / `style-src 'self'`, aucune exception `unsafe-inline`).
Elle n'est tenable que parce que le site ne contient ni style ni script en
ligne : `astro.config.mjs` force `inlineStylesheets: "never"` et le script du
menu mobile vit dans `public/js/nav.js`. **Toute feuille de style ou tout
script inséré en ligne sera bloqué par le navigateur.**

### Propriété du compte

Le projet est hébergé sur le compte Cloudflare personnel « Apiruck Account ».
Ce compte reste l'hébergement retenu pour la mise en ligne actuelle.

Le domaine `www.passerelle-trotteurs.fr` est actuellement servi par AWS
CloudFront et sa zone DNS est gérée chez OVH. Le basculement du domaine
nécessite d'abord la récupération du compte OVH — voir l'audit de propriété
de la plateforme.

### Bascule du domaine

Le code est préparé pour la bascule : le domaine de production est indexable,
les adresses `*.pages.dev` restent en `noindex`, l'ancien chemin `/fr/...` est
redirigé vers chaque nouvelle page et le domaine sans `www` est redirigé vers
le domaine canonique.

Ordre de bascule :

0. Au moins une heure avant la bascule, réduire temporairement le TTL du CNAME
   `www` de 3600 à 300 secondes, puis le remettre à 3600 après validation.
1. Ajouter `www.passerelle-trotteurs.fr` comme domaine personnalisé dans le
   projet Cloudflare Pages et attendre qu'il soit prêt.
2. Chez OVH, remplacer uniquement le CNAME `www` qui pointe actuellement vers
   AWS CloudFront par la cible `passerelle-trotteurs-site.pages.dev` indiquée
   par Cloudflare Pages. Ne modifier aucun enregistrement MX de messagerie.
3. Conserver d'abord le domaine nu `passerelle-trotteurs.fr` sur son adresse A
   actuelle : il redirige déjà vers `www`. Pour le servir plus tard depuis
   Pages, il faudra soit déplacer la zone DNS vers Cloudflare, soit utiliser un
   service DNS compatible avec l'aplatissement CNAME à la racine.
4. Vérifier le certificat, les redirections, `robots.txt`, le sitemap et les
   principales pages sur le domaine public.
5. Soumettre le sitemap dans Google Search Console et Bing Webmaster Tools.

Le site n'installe ni mesure d'audience, ni pixel publicitaire, ni cookie. Une
bannière de consentement n'est donc pas nécessaire. Si un outil marketing est
ajouté plus tard, la politique et le consentement devront être revus avant son
activation.

## À faire

- [ ] Publier de vraies fiches chevaux (le système est prêt, les données
      manquent — voir « Ajouter un cheval »)
- [ ] Version anglaise
- [ ] Photographies haute définition

## Ajouter un cheval

> **Pour l'association :** [docs/GUIDE.md](docs/GUIDE.md) explique la manipulation
> pas à pas depuis le navigateur, sans rien installer. La section ci-dessous est
> la référence technique du schéma.

Créer un fichier dans `src/content/chevaux/`, par exemple `ulysse.md` :

```markdown
---
nom: "Ulysse du Vivier"
statut: "vente"          # vente | adoption | adoption-directe
annee: 2018
sexe: "hongre"           # hongre | jument | entier
robe: "Bai"
taille: "1,62 m"
montable: true
structure: "Écuries de la Brèche"
departement: "Oise"
participation: "Prix sur demande"
resume: "Une phrase de présentation, affichée sur la vignette."
photos:
  - src: "/media/chevaux/ulysse-1.jpg"
    alt: "Ulysse au pré"
updated: 2026-07-25
---

Le texte long de la fiche : caractère, travail depuis la réforme, profil de
cavalier recherché, soins à prévoir.
```

Les photos vont dans `public/media/chevaux/`. La fiche apparaît
automatiquement sur `/adopter` et sur `/adopter/ulysse`.

- `placed: true` garde la fiche visible en la marquant « Placé ».
- `draft: true` réserve la fiche au mode développement : elle ne part pas en
  production. Les trois fiches `exemple-*.md` servent uniquement de modèle et
  sont en `draft`.
- Supprimer le fichier retire le cheval du site.

Tant qu'aucun cheval n'est publié, `/adopter` affiche un encart renvoyant vers
le groupe Facebook et vers le formulaire de contact.

## Annonces de l'intranet (chevaux à la vente)

Les structures proposent leurs chevaux à la vente depuis l'intranet
Passerelle ; le webmaster valide chaque annonce. Le site lit ensuite ces
annonces validées et les publie dans « Chevaux à la vente », à côté des
fiches écrites à la main.

**Comment ça marche**

- `scripts/annonces/import.mjs` tourne avant chaque `npm run build`
  (`prebuild`). Il lit l'export de l'intranet
  (`/annonces/export/v1`, lu par `passerelle-annonces.pocarles.com`) avec le
  jeton `INTRANET_ANNONCES_TOKEN`, vérifie tout le flux, télécharge les
  médias, puis remplace d'un coup les deux dossiers qui lui appartiennent :
  `src/content/chevaux/intranet/` (une fiche par annonce, adresse
  `/adopter/<nom>-<8 premiers caractères de l'identifiant>/`) et
  `public/media/annonces/`. Ces deux dossiers ne sont pas suivis par Git.
- Chaque annonce est identifiée par son identifiant permanent : ajoutée,
  mise à jour ou retirée selon l'export. Les fiches écrites à la main
  (`src/content/chevaux/*.md`) ne sont jamais modifiées ; l'import refuse
  de tourner si un fichier qu'il n'a pas écrit se trouve dans ses dossiers.
- Les photos sont redessinées en JPEG neuf (aucune métadonnée, ni GPS) ;
  les vidéos sont recopiées par ffmpeg sans aucune métadonnée (MOV converti
  en MP4). Une vidéo de plus de 25 Mio (limite de Cloudflare Pages), d'un
  format inconnu ou illisible n'est pas publiée ; l'annonce, si, et l'import
  le signale.
- Les textes de l'intranet sont affichés tels quels, jamais interprétés
  comme du Markdown ou du HTML. Pas de coordonnées de la structure : le
  contact passe par Passerelle. Un texte contenant un e-mail, un téléphone
  ou un lien arrête l'import.
- Deux lectures du même export ne modifient aucun fichier.
- L'export est lu par un tunnel Cloudflare, et non directement sur
  l'intranet : une partie des machines de GitHub Actions ne peut pas joindre
  le serveur de l'intranet (connexions perdues avant d'y arriver, constaté
  le 19 décembre 2026). Le tunnel ne laisse passer que l'export et ses
  médias ; le jeton reste obligatoire.

**En cas d'échec** (intranet injoignable, jeton refusé, export vide ou
mal formé), l'import s'arrête avant de toucher quoi que ce soit, le build
échoue et le site en ligne garde les annonces déjà publiées. Un export
valide qui ne contient plus aucune annonce, en revanche, retire toutes les
annonces de l'intranet : c'est le cas normal quand le dernier cheval est
vendu ou retiré. Tant que le jeton est réglé, un intranet en panne bloque
aussi la publication des modifications faites à la main : elles partent
dès qu'il répond de nouveau.

**Mise à jour automatique.** Le workflow « Annonces de l'intranet »
(`.github/workflows/annonces.yml`) vérifie toutes les 15 minutes si
l'export ou `main` ont changé depuis le dernier déploiement, et ne lance le
workflow Deploy que dans ce cas. Si l'intranet ne répond pas correctement
(par exemple pendant les quelques secondes d'une mise à jour), la
vérification réessaie jusqu'à trois fois, à 30 secondes d'intervalle, avant
d'échouer. Dépôt public : ces exécutions sont
gratuites. GitHub suspend les tâches planifiées d'un dépôt public resté 60
jours sans commit : la réactiver alors depuis l'onglet Actions.

**Réglages**

| Où | Nom | Rôle |
| --- | --- | --- |
| Secrets GitHub Actions du dépôt | `INTRANET_ANNONCES_TOKEN` | jeton de l'export. Absent : import désactivé, seules les fiches écrites à la main sont publiées |
| variable d'environnement, sur sa machine (optionnelle) | `INTRANET_ANNONCES_URL` | autre adresse d'export, par exemple la préproduction de l'intranet |

`npm run deploy` (déploiement manuel) refuse de publier sans le jeton, pour
ne jamais retirer les annonces par erreur ; `INTRANET_ANNONCES=off` permet
de le faire exprès.

**Sur sa machine**

```bash
npm test                                         # tests de l'import (exports de test, chevaux inventés)
INTRANET_ANNONCES_TOKEN=… npm run annonces:import # importer sans construire
INTRANET_ANNONCES_TOKEN=… npm run annonces:import -- --check  # lire et vérifier l'export, sans rien écrire
```

## Actualités

Les 37 articles ont été rapatriés depuis l'ancien site Yapla dans
`src/content/actualites/`, images comprises (`public/media/actualites/`). Le
site ne dépend plus de `www.passerelle-trotteurs.fr` : aucun lien ne pointe
vers l'ancien site.

Le champ `legacyUrl` de chaque article conserve son ancienne adresse, pour
mettre en place des redirections le jour de la bascule.

### Non repris de l'ancien site

- la boutique, qui reste un lien externe.

## Mécènes & ambassadeurs

`src/data/mecenes.ts` liste les partenaires par famille, avec leur logo dans
`public/media/mecenes/`. Sur l'ancien site ils n'apparaissaient que sous forme
de logos, sans nom ni lien : les noms ont été relevés sur les logos eux-mêmes.

Le champ `url` n'est renseigné que pour les sites vérifiés — un partenaire sans
URL s'affiche sans lien. **Ne pas ajouter d'URL sans l'avoir ouverte.**

Restent à confirmer auprès de l'association :

- **Karisma Consulting** — lien rapproché par nom et département (Chantilly,
  Oise) ; le slogan du logo ne figure plus sur le site actuel.
- **Equi-libre** — pas de site trouvé ; l'activité semble portée par Aurélie
  Malet elle-même. Sans lien pour l'instant.

La page Arqana Trot de l'ancien site n'a pas été reprise telle quelle : son
contenu se limitait à une présentation et au calendrier des ventes 2025,
devenu obsolète. Arqana Trot figure parmi les partenaires, avec un lien vers
son site.
