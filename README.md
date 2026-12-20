# Ma cave à vin

Application web personnelle pour gérer sa cave à vin. Elle s'installe sur le téléphone comme une app (PWA), marche hors ligne et garde les données sur l'appareil.

## Design « tuiles » (décembre 2026)

- Accueil : titre « Une quille pour ce soir ? », deux encarts (quilles en cave, quilles à boire) et une tuile par couleur de vin.
- Toucher une tuile l'ouvre : valeur de la cave, filtres (Toutes, À boire, À garder, Épuisés), liste des vins. Toucher un vin affiche sa fiche avec « J'en ai bu une », « + 1 quille » et « Modifier ».
- Bouton « + Ajouter un rouge / un blanc… » dans chaque tuile, qui ouvre le formulaire avec la couleur déjà choisie.
- Polices : Rammetto One (titres), Inter Tight (texte). Mode clair uniquement pour l'instant.
- La recherche plein texte et le mode sombre de la version précédente ne sont pas repris dans ce design.

## Sauvegarde en ligne (Vercel)

Les vins sont gardés dans le téléphone **et** en ligne, dans un fichier privé de Vercel Blob (stockage gratuit inclus dans l'offre Hobby de Vercel).

- `api/cave.js` : petite fonction Vercel qui lit (`GET /api/cave`) et enregistre (`PUT /api/cave`) toute la cave dans le fichier `cave.json`. Les déploiements d'aperçu utilisent `cave-apercu.json` pour ne pas toucher à la vraie cave.
- Chaque appel doit porter le code secret, comparé à la variable d'environnement `CAVE_CODE` du projet Vercel.
- Dans l'app : menu ⋮ → « Activer la sauvegarde en ligne », entrer le code. À la première activation, les vins du téléphone et ceux déjà en ligne sont réunis (pour un même vin, la version modifiée le plus récemment l'emporte).
- Ensuite, chaque changement est envoyé en ligne ; à l'ouverture, l'app relit la cave en ligne. Hors ligne, les changements attendent le retour du réseau.
- Depuis GitHub Pages, l'app appelle l'adresse Vercel (`caveavin-kappa.vercel.app`), autorisée dans `api/cave.js`.

## Fonctions (v1)

- Ajouter, modifier, supprimer un vin : nom, domaine, appellation, région, cépages (autant que voulu), millésime, couleur, quantité, prix, période de garde (de / jusqu'à), notes de dégustation.
- Boutons **+ / −** sur chaque vin pour ajouter ou retirer une bouteille, avec « Annuler » pendant 5 secondes.
- Recherche plein texte (sans tenir compte des accents) et filtres par couleur, région et état de garde (à boire, à garder, apogée dépassée).
- Tri par nom, millésime, urgence à boire ou date d'ajout.
- Résumé : nombre de bouteilles, de références, de bouteilles prêtes à boire, valeur estimée.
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
- **Stockage dans le navigateur (`localStorage`) + sauvegarde en ligne** : l'app marche hors ligne avec la copie du téléphone, et la copie en ligne (Vercel Blob) fait foi entre appareils. L'export / import JSON reste disponible.
- **Une fiche = un vin (même cuvée, même millésime) avec une quantité**, et non une fiche par bouteille. Un vin à 0 bouteille est conservé (avec ses notes) et masqué par défaut ; case « Afficher les vins épuisés » pour le revoir.
- **Période de garde en années** (« à boire à partir de » / « jusqu'à »), comparée à l'année en cours.
- **Couleurs proposées** : rouge, blanc, rosé, effervescent, liquoreux / moelleux, orange, autre.
- **Prix en euros, par bouteille.**

## Fichiers

- `index.html`, `style.css`, `app.js` : l'application.
- `manifest.webmanifest`, `sw.js`, `icons/` : installation et fonctionnement hors ligne. Changer `CACHE` dans `sw.js` à chaque mise à jour.
