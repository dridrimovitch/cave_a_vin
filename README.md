# Ma cave à vin

Application web personnelle pour gérer sa cave à vin. Elle s'installe sur le téléphone comme une app (PWA), marche hors ligne et garde les données sur l'appareil.

## Design « tuiles » (décembre 2026)

- Accueil : titre « Une quille pour ce soir ? », une ligne de résumé (quilles en cave, bouton « à boire », loupe) et une tuile par couleur de vin.
- Toucher une tuile l'ouvre en plein écran : filtres (Toutes, À boire, À garder, Épuisés) et liste des vins sur fond clair, avec la garde en toutes lettres. Sans photo, la vignette est une bouteille à la couleur du vin.
- Toucher un vin (ici ou dans les statistiques) ouvre sa fiche en plein écran : étiquette, quilles en cave, note moyenne, quilles déjà bues, barre de garde, détails et dégustations, avec « J'en ai bu une », « + 1 quille » et « Modifier ». En revenant, la liste reste où elle était.
- Bouton « + Ajouter un rouge / un blanc… » en bas de chaque liste, qui ouvre le formulaire avec la couleur déjà choisie.
- Polices : Rammetto One (titres), Inter Tight (texte). Mode clair uniquement pour l'instant.
- « À boire » : tous les vins à point, toutes couleurs réunies, le plus pressé d'abord (« À ouvrir vite » : garde finie d'ici la fin de l'an prochain ; « Rien ne presse » ; « Apogée dépassée », non comptée dans le total). Filtre par couleur.
- Recherche (loupe de l'accueil) : nom, domaine, appellation, couleur, millésime, région, cépages, notes, sans tenir compte des accents ni de l'ordre des mots. Elle couvre la cave, les vins épuisés et les souhaits. Champ vide : toute la cave de A à Z.
- Le mode sombre de la version précédente n'est pas repris dans ce design.

## Carnet de dégustation

- « J'en ai bu une » retire une quille du stock, la note dans le carnet à la date du jour, puis ouvre une fiche facultative : note sur 5, moment (trop jeune, à point, trop vieux), accord ou convives, commentaire, date.
- Onglet « Carnet » : toutes les quilles ouvertes, mois par mois. Les dégustations d'un vin sont aussi dans sa fiche. Même ligne de vin que dans la cave, sur fond clair. La couleur du vin y est toujours écrite, avec une pastille (de même dans les souhaits). Une rangée de filtres combinables : critère (4 ★ et plus, à noter, trop jeune, à point, trop vieux) et couleur ; les compteurs suivent. Toucher une dégustation permet de la compléter ou de remettre la quille en cave.
- Données : champ `tastings` de chaque vin (`{ id, date, rating, moment, pairing, comment }`), donc dans la même ligne Supabase, sans changement de la base. Supprimer un vin supprime ses dégustations.

## Statistiques

Onglet « Stats », calculé à partir des vins et du carnet, sans donnée supplémentaire ni changement de la base. Le total (quilles, vins différents) tient sur une ligne sous le titre ; Rammetto One est réservée au titre de la page :

- **À boire, année par année** : quilles à point pour chacune des 8 prochaines années (une quille compte chaque année de sa période de garde), années sans rien à point, vins de l'année choisie. Un rond par quille, à sa couleur ; dans une grande cave, un rond vaut plusieurs quilles et la page le dit.
- **Ce que contient la cave** : quilles en stock par couleur, région, cépage ou millésime.
- **Ce qui a été bu** : quilles ouvertes par mois sur 12 mois, moment de dégustation, vins les mieux notés (moyenne d'au moins 3 ★).
- **Valeur** : total au prix d'achat et prix moyen des quilles en stock dont le prix est connu. C'est le seul endroit où la valeur de la cave est affichée.

Toucher un vin ouvre sa fiche.

## Liste de souhaits

- Bouton cœur « Souhaits » en haut à droite : les vins repérés mais pas encore achetés, filtrables par couleur. « + vin cool à trouver » ouvre le formulaire pour un souhait ; le bouton + de la barre du bas affiche d'abord deux options, « Dans ma cave » et « Dans mes souhaits ».
- Toucher un souhait ouvre sa fiche en plein écran, avec « Je l'ai acheté » et « Modifier ».
- « Je l'ai acheté » demande millésime, quantité, prix payé et garde, puis fait passer le vin dans la cave (avec « Annuler »). Le prix vu est rappelé mais pas repris, pour ne pas fausser le budget.
- Un souhait ne compte ni dans la cave ni dans les statistiques.
- Données : un souhait est un vin avec `wish: true`, `quantity: 0` et `seenAt` (où il a été repéré). Photo, sauvegarde en ligne et export marchent donc comme pour les autres vins, sans changement de la base.

## Photo de l'étiquette

- Dans le formulaire : « Prendre une photo » ou « Choisir une photo ». Miniature dans la liste et dans le carnet, photo en grand au toucher.
- L'app réduit la photo avant de la garder (1 280 px au plus, environ 200 Ko). Le vin porte `photo: { id, thumb }` ; la miniature (quelques Ko) suit donc le vin partout, même hors ligne.
- La grande photo est gardée dans le téléphone (IndexedDB) et en ligne, dans l'espace fichiers « Storage » de Supabase (`etiquettes`, ou `etiquettes-apercu` pour les aperçus), privé et créé tout seul au premier envoi. `api/photo.js` est le seul accès, avec le même code secret. Variables utilisées, fournies par l'intégration Supabase : `SUPABASE_URL` et `SUPABASE_SECRET_KEY` (à défaut `SUPABASE_SERVICE_ROLE_KEY`).
- Hors ligne, la photo attend dans le téléphone et part au retour du réseau. Sur un autre appareil, la grande photo est téléchargée la première fois qu'on la regarde, puis gardée.
- Une photo retirée ou remplacée, ou celle d'un vin supprimé, est effacée en ligne à la première synchronisation après 10 minutes (le temps d'annuler).
- L'export JSON contient les miniatures, pas les grandes photos.

## Sauvegarde en ligne (Supabase)

Les vins sont gardés dans le téléphone **et** en ligne, dans une base de données Supabase (offre gratuite), reliée au projet Vercel par l'intégration Supabase de Vercel.

- `api/cave.js` : petite fonction Vercel qui lit (`GET /api/cave`) et enregistre (`PUT /api/cave`) la cave. Une ligne par vin dans la table `wines` (créée toute seule au premier appel) ; les déploiements d'aperçu utilisent la table `wines_apercu` pour ne pas toucher à la vraie cave.
- Fusion vin par vin : pour chaque vin, la version modifiée le plus récemment l'emporte (`changed_at`). Un vin n'est effacé que s'il a été supprimé dans l'app après sa dernière modification ; la ligne est alors gardée avec `deleted_at` rempli, pour qu'un appareil resté avec une copie ancienne ne le fasse pas revenir. Un appareil en retard ne peut donc ni effacer ni écraser les vins ajoutés ou modifiés ailleurs.
- Diagnostic sans code : `GET /api/cave?check` dit si les réglages sont présents et si la base répond (sans aucune donnée).
- Connexion à la base : variable `POSTGRES_URL`, ajoutée par l'intégration Supabase. La table a la sécurité par ligne (RLS) activée sans règle : seule la fonction peut la lire.
- Chaque appel doit porter le code secret, comparé à la variable d'environnement `CAVE_CODE` du projet Vercel.
- Dans l'app : menu ⋮ → « Activer la sauvegarde en ligne », entrer le code. À la première activation, les vins du téléphone et ceux déjà en ligne sont réunis.
- Ensuite, chaque changement (et chaque suppression) est envoyé en ligne, et la base renvoie la cave réunie ; à l'ouverture, l'app relit la cave en ligne. Hors ligne, les changements attendent le retour du réseau.
- Depuis GitHub Pages, l'app appelle l'adresse Vercel (`caveavin-kappa.vercel.app`), autorisée dans `api/cave.js`.

## Fonctions (v1)

- Ajouter, modifier, supprimer un vin : nom, domaine, appellation, région, cépages (autant que voulu), millésime, couleur, quantité, prix, période de garde (de / jusqu'à), notes de dégustation.
- Boutons **+ / −** sur chaque vin pour ajouter ou retirer une bouteille, avec « Annuler » pendant 5 secondes.
- Recherche plein texte (sans tenir compte des accents) et filtres par couleur, région et état de garde (à boire, à garder, apogée dépassée).
- Tri par nom, millésime, urgence à boire ou date d'ajout.
- Résumé : nombre de bouteilles, de références et de bouteilles prêtes à boire.
- Export / import d'une sauvegarde JSON (menu ⋮).

## Lancer en local

Aucune installation : il suffit de servir le dossier.

```sh
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Installer sur le téléphone

L'app doit être servie en HTTPS, par exemple avec GitHub Pages (Settings → Pages → branche `main`, dossier racine). Ouvrir ensuite l'adresse sur le téléphone :

- **iPhone (Safari)** : Partager → « Sur l'écran d'accueil ».
- **Android (Chrome)** : menu ⋮ → « Installer l'application ».

## Choix faits par hypothèse

- **Pas de framework ni d'étape de build** : HTML, CSS et JavaScript simples, pour pouvoir héberger tel quel et modifier facilement.
- **Stockage dans le navigateur (`localStorage`) + sauvegarde en ligne** : l'app marche hors ligne avec la copie du téléphone, et la copie en ligne (Supabase) fait foi entre appareils. L'export / import JSON reste disponible.
- **Une fiche = un vin (même cuvée, même millésime) avec une quantité**, et non une fiche par bouteille. Un vin à 0 bouteille est conservé (avec ses notes) et masqué par défaut ; case « Afficher les vins épuisés » pour le revoir.
- **Période de garde en années** (« à boire à partir de » / « jusqu'à »), comparée à l'année en cours.
- **Couleurs proposées** : rouge, blanc, rosé, effervescent, liquoreux / moelleux, orange, autre.
- **Prix en euros, par bouteille.**

## Fichiers

- `index.html`, `style.css`, `app.js` : l'application.
- `manifest.webmanifest`, `sw.js`, `icons/` : installation et fonctionnement hors ligne. Changer `CACHE` dans `sw.js` à chaque mise à jour.
