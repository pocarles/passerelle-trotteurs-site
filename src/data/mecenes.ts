/**
 * Mécènes et partenaires, repris de la page « Nos mécènes & ambassadeurs » de
 * l'ancien site, où ils n'apparaissaient que sous forme de logos sans nom ni
 * lien. Les noms ont été relevés sur les logos eux-mêmes.
 *
 * `url` n'est renseignée que pour les sites vérifiés. Un partenaire sans URL
 * s'affiche sans lien — mieux vaut pas de lien qu'un lien mort.
 */
export type Mecene = {
  nom: string;
  /** Sans logo, la carte affiche le nom en grand. */
  logo?: string;
  url?: string;
  /** Page dédiée sur le site : la carte y renvoie à la place du site externe. */
  page?: string;
};

/** Liens de la page dédiée à Markel Equine (vérifiés sur markelequine.com). */
export const markel = {
  site: "https://www.markelequine.com/",
  instagram: "https://www.instagram.com/markelequine/",
  contact: "https://www.markelequine.com/fr/contactez-nous",
};

export const meceneGroupes: { titre: string; membres: Mecene[] }[] = [
  {
    titre: "La filière et ses institutions",
    membres: [
      {
        nom: "Société du Trotteur Français",
        logo: "/media/mecenes/setf.png",
        url: "https://www.letrot.com",
      },
      {
        nom: "Fédération Nationale des Courses Hippiques",
        logo: "/media/mecenes/fnch.png",
        url: "https://www.fnch.fr",
      },
      {
        nom: "AFASEC — L’École des courses hippiques",
        logo: "/media/mecenes/afasec.png",
        url: "https://www.afasec.fr",
      },
      {
        nom: "Au-Delà des Pistes",
        logo: "/media/mecenes/addp.png",
        url: "https://www.audeladespistes.fr",
      },
      {
        nom: "Conseil des Chevaux Hauts-de-France",
        logo: "/media/mecenes/conseil-chevaux-hdf.png",
        url: "https://chevaux-hauts-de-france.com",
      },
      {
        nom: "Région Hauts-de-France",
        logo: "/media/mecenes/region-hauts-de-france.png",
        url: "https://www.hautsdefrance.fr",
      },
    ],
  },
  {
    titre: "Hippodromes et sociétés de courses",
    membres: [
      {
        nom: "Hippodrome d’Amiens",
        logo: "/media/mecenes/hippodrome-amiens.png",
        url: "https://www.hippodrome-amiens.fr",
      },
      {
        nom: "Hippodrome de La Capelle",
        logo: "/media/mecenes/hippodrome-la-capelle.png",
        url: "https://hippodromelacapelle.fr",
      },
      {
        nom: "Société des Courses de Strasbourg",
        logo: "/media/mecenes/courses-strasbourg.png",
        url: "https://www.hippodrome-strasbourg.fr",
      },
      {
        nom: "Hippodrome de Cabourg",
        logo: "/media/mecenes/hippodrome-cabourg.png",
        url: "https://www.hippodrome-cabourg.com/",
      },
      {
        nom: "Hippodrome de Carentan-les-Marais",
        // Pas de site trouvé : page Facebook de la Société des courses.
        url: "https://www.facebook.com/hippodromecarentan/",
      },
      {
        nom: "Hippodrome du Mont-Saint-Michel",
        url: "https://hippodrome-mont-saint-michel.com/",
      },
      {
        nom: "Hippodrome de Vire",
        logo: "/media/mecenes/hippodrome-vire.png",
        url: "https://hippodrome-vire-normandie.fr/",
      },
      {
        // Aucun site ni page officielle trouvés : pas de lien.
        nom: "Hippodrome de Lannemezan",
      },
    ],
  },
  {
    titre: "Entreprises et partenaires",
    membres: [
      {
        nom: "Arqana Trot",
        logo: "/media/mecenes/arqana-trot.png",
        url: "https://www.arqana-trot.com",
      },
      {
        nom: "AUCTAV",
        logo: "/media/mecenes/auctav.png",
        url: "https://www.auctav.com",
      },
      {
        nom: "Crédit Agricole Brie Picardie",
        logo: "/media/mecenes/credit-agricole-brie-picardie.png",
        url: "https://www.credit-agricole.fr/ca-briepicardie",
      },
      {
        nom: "Markel Equine — assurance équine",
        logo: "/media/mecenes/markel.png",
        url: "https://www.markelequine.com/",
        page: "/mecenes/markel",
      },
      {
        nom: "Karisma Consulting",
        logo: "/media/mecenes/karisma-consulting.png",
        // Rapproché par nom + département (Chantilly, Oise), pas confirmé par
        // l'association. À valider.
        url: "https://karismaconsulting.com",
      },
      {
        nom: "Equi-libre — massage équin et canin",
        logo: "/media/mecenes/equi-libre.png",
      },
    ],
  },
  {
    titre: "Marques partenaires",
    membres: [
      {
        nom: "Mila Moka",
        logo: "/media/mecenes/mila-moka.png",
        url: "https://milamoka.com/",
      },
      {
        nom: "Forestier Sellier",
        logo: "/media/mecenes/forestier.png",
        url: "https://forestier.com/",
      },
      {
        nom: "Padd Saint-Ouen-l’Aumône",
        logo: "/media/mecenes/padd.png",
        url: "https://www.padd.fr/nos-magasins/13-saint-ouen-l-aumone",
      },
      {
        nom: "WhakaOra",
        logo: "/media/mecenes/whakaora.png",
        url: "https://whakaora.fr/",
      },
    ],
  },
  {
    titre: "Médias",
    membres: [
      { nom: "24H au Trot", logo: "/media/mecenes/24h-au-trot.png" },
    ],
  },
];

export const ambassadeurs = [
  {
    slug: "jade-darling",
    nom: "Jade & Darling des Mares",
    role: "Ambassadrice reconversion",
    resume:
      "Une trotteuse réformée et sa cavalière : la preuve, sur sept ans, que la persévérance et la patience font des merveilles.",
    photo: "/media/ambassadeurs/darling-1.jpg",
    instagram: "https://www.instagram.com/dance_with_darling",
  },
];
