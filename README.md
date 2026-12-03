# Test de présélection en ligne — Formation en alternance Vente BtoC

Application web du test de présélection (Elite Experience × Groupe Zino, Abidjan) :
les candidats passent le test sur leur téléphone via un lien personnel, les QCM sont corrigés
automatiquement, les questions ouvertes sont notées par un agent IA (Claude) selon la grille du
document de référence, et le correcteur retrouve notes, alertes et décision dans un espace dédié.

## Fonctionnalités

**Côté candidat** (`/t/<lien-unique>`)
- Lien personnel par candidat, une seule tentative par numéro de téléphone.
- Consignes puis chronomètre de 10 minutes ancré sur l'horloge du serveur (un rechargement de page ne remet pas le temps à zéro).
- Une question par écran, sans retour arrière : le bouton « précédent » du navigateur est neutralisé.
- Détection des sorties d'onglet ou de fenêtre : avertissement à la première, envoi automatique à la deuxième.
- Envoi automatique à la fin du temps, sauvegarde locale des réponses en cas de coupure réseau.
- Message de confirmation à la fin, sans affichage du score.

**Côté correcteur** (`/admin`, protégé par mot de passe)
- Création des candidats un par un ou par import en masse (« Nom ; Téléphone »), génération des liens, envoi WhatsApp en un clic.
- Tableau des candidats : statut, score QCM, score des ouvertes, total, décision (seuils du document), alertes (Q4 éliminatoire, Q5 forte), sorties d'onglet, envoi automatique, hors délai.
- Fiche candidat : copie complète, avis IA par question ouverte avec justification, notation manuelle qui prime sur l'IA, relance de la notation IA, nouvelle tentative, suppression.
- Export CSV (compatible Excel).

## Installation

```powershell
npm install
```

Copier `.env.example` vers `.env.local` et renseigner :

| Variable | Rôle |
| --- | --- |
| `ADMIN_PASSWORD` | Mot de passe de l'espace correcteur |
| `SESSION_SECRET` | Chaîne aléatoire longue servant à signer le cookie de session |
| `DATABASE_URL` | `file:data/preselect.db` en local, ou une URL Turso (`libsql://...`) en production |
| `DATABASE_AUTH_TOKEN` | Jeton Turso (production uniquement) |
| `ANTHROPIC_API_KEY` | Clé API Anthropic pour la notation IA des questions ouvertes |
| `APP_URL` | URL publique de l'application, utilisée pour générer les liens candidats |

Lancer en développement :

```powershell
npm run dev
```

Puis ouvrir http://localhost:3000/admin.

## Notation IA des questions ouvertes

À chaque soumission, les trois questions ouvertes (Q6, Q9, Q10) sont envoyées à Claude
(`claude-opus-5-5`) avec la grille de notation du document. Le modèle renvoie, pour chaque question,
une note 0 / 0,5 / 1, une justification en français et un signal d'alerte éventuel. Le résultat est
visible dans la fiche du candidat ; le correcteur peut le remplacer par une note manuelle.

Sans clé API, les soumissions sont enregistrées normalement et les questions ouvertes restent
« à noter » manuellement.

## Règles de décision

| Total /10 | Décision |
| --- | --- |
| 7,5 et plus | Retenu en priorité |
| 5,5 à 7 | Liste d'attente |
| Moins de 5,5 | Non retenu |

Une réponse C ou D à la question 4 déclenche une alerte éliminatoire : la décision passe à « Non retenu »
quel que soit le score. Une réponse A à la question 5 déclenche une alerte forte, signalée mais non éliminatoire.

## Mise en production

1. Créer une base Turso (https://turso.tech) et renseigner `DATABASE_URL` et `DATABASE_AUTH_TOKEN`.
2. Déployer sur Vercel (ou tout hébergeur Node.js) avec les variables d'environnement ci-dessus et `APP_URL` = l'URL publique.
3. Vérifier qu'un lien candidat s'ouvre correctement sur mobile avant d'envoyer la première vague.

Le contenu du test (questions, corrigé, grille des ouvertes, seuils, durée, nombre de sorties d'onglet tolérées)
est centralisé dans `lib/test-content.ts`.
