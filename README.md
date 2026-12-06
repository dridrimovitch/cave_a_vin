# Ma cave à vin

Application web personnelle pour gérer sa cave à vin. Elle s'installe sur le téléphone comme une app (PWA), marche hors ligne et garde les données sur l'appareil.

## Fonctions (v1)

- Ajouter, modifier, supprimer un vin : nom, domaine, appellation, région, millésime, couleur, quantité, emplacement, prix, période de garde (de / jusqu'à), notes de dégustation.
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
- **Stockage dans le navigateur (`localStorage`)** : les données restent sur l'appareil, sans compte ni serveur. Elles ne se synchronisent pas entre appareils ; d'où l'export / import JSON pour sauvegarder ou transférer.
- **Une fiche = un vin (même cuvée, même millésime) avec une quantité**, et non une fiche par bouteille. Un vin à 0 bouteille est conservé (avec ses notes) et masqué par défaut ; case « Afficher les vins épuisés » pour le revoir.
- **Période de garde en années** (« à boire à partir de » / « jusqu'à »), comparée à l'année en cours.
- **Couleurs proposées** : rouge, blanc, rosé, effervescent, liquoreux / moelleux, orange, autre.
- **Prix en euros, par bouteille.**

## Fichiers

- `index.html`, `style.css`, `app.js` : l'application.
- `manifest.webmanifest`, `sw.js`, `icons/` : installation et fonctionnement hors ligne. Changer `CACHE` dans `sw.js` à chaque mise à jour.
