# SAS – Inspecteur d'index (extension Chrome)

Ajoute en haut à droite de chaque carte de la page de recherche SAS un bouton **SAS ●** (participe) / **SAS ○** (ne participe pas).
Au clic, une fenêtre affiche les champs SAS de l'index de recherche :

| Champ index | Affichage |
|---|---|
| `bs_sas_participation` | Oui / Non |
| `its_sas_participation_via` | valeur brute |
| `bs_sas_overbooking` | Oui / Non |
| `bs_sas_is_interfaced` | Oui / Non |
| `bs_sas_is_pdm_interfaced` | Oui / Non |
| `bs_sas_editor_disabled` | Oui / Non |
| `ss_sas_timezone` | valeur brute |
| `its_sas_settings_update` | date jj/mm/aaaa (heure de Paris) + timestamp brut |

Un badge **PROD** (rouge) ou **INTÉGRATION** (gris) indique l'environnement. Le bouton « Copier les champs SAS (JSON) » copie uniquement les champs SAS, l'environnement et le nid.

## Installation
1. Ouvrir `chrome://extensions`
2. Activer le **Mode développeur** (en haut à droite)
3. **Charger l'extension non empaquetée** → choisir le dossier `sas-index-inspector`
4. Recharger la page de recherche SAS

## Fonctionnement
- `inject.js` (contexte de la page) écoute les réponses `fetch`/XHR vers `/json-api/search/request` et les transmet.
- `content.js` vérifie le format des messages et des valeurs, ne garde en mémoire que l'identité minimale
  et les champs SAS (1 000 fiches max), et rattache chaque carte à sa fiche par le **nom affiché** + la **proximité GPS** entre le lien carte
  de la carte (`data-details`) et `locs_field_geolocalisation_latlon` (≤ 2 km si un seul professionnel porte ce nom,
  ≤ 500 m et candidat unique en cas d'homonymes). Correspondance ambiguë → pas de bouton.
- L'identifiant `search-card-<n>` des cartes n'est **pas** l'its_nid : il n'est pas utilisé.
- Les cartes CPTS viennent d'une autre API (`/sas/api/drupal/search/cpts`) : elles n'ont pas de bouton.
- Aucune permission, aucune requête supplémentaire, aucune donnée envoyée à l'extérieur.

## Environnements couverts
- Intégration : `https://sas.integration.santefr.esante.gouv.fr`
- Production : `https://sas.sante.fr`

## Autres environnements
Ajouter l'URL dans les deux blocs `matches` de `manifest.json` et dans `ENVS` en tête de `content.js`, puis recharger l'extension.

## Cartes sans bouton
- Cartes CPTS, ou professionnels qui ne viennent pas de l'index de recherche.
- Homonymes trop proches ou position trop éloignée de celle de l'index (choix volontaire : mieux vaut rien qu'une mauvaise fiche).
- Si la structure de la page change : adapter `CARD_SELECTOR` en tête de `content.js`.
