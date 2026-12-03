# Test de présélection en ligne — Formation en alternance Vente BtoC

Application web du test de présélection (Elite Experience × Groupe Zino, Abidjan) :
les candidats reçoivent par email un lien unique (généré par script ou depuis l'espace correcteur,
puis envoyé par l'outil de mailing), passent le test sur leur téléphone, les QCM sont corrigés
automatiquement, les questions ouvertes sont notées par un agent IA (DeepSeek) selon la grille du
document de référence, et le correcteur retrouve notes, alertes et décision dans un espace dédié.

## Fonctionnalités

**Côté candidat** (`/t/<lien-unique>`)
- Date limite affichée dans les consignes ; passé ce délai, le lien affiche « Test clos ».
- Lien unique reçu par email ; le candidat saisit lui-même son nom et son numéro de téléphone au démarrage.
- Une seule tentative par numéro de téléphone : un numéro déjà utilisé sur un autre lien est refusé.
- Dès le démarrage, le lien est verrouillé sur l'appareil et le navigateur du candidat (cookie signé) : transféré à
  quelqu'un d'autre, il affiche « Lien déjà utilisé sur un autre appareil ». Le correcteur peut le déverrouiller.
- Consignes puis chronomètre de 10 minutes ancré sur l'horloge du serveur (un rechargement de page ne remet pas le temps à zéro).
- Une question par écran, sans retour arrière : le bouton « précédent » du navigateur est neutralisé.
- Détection des sorties d'onglet ou de fenêtre : avertissement à la première, envoi automatique à la deuxième.
- Envoi automatique à la fin du temps, sauvegarde locale des réponses en cas de coupure réseau.
- Message de confirmation à la fin, sans affichage du score.

**Côté correcteur** (`/admin`, protégé par mot de passe)
- Génération des liens uniques depuis une liste d'emails collée (un lien par email, un email déjà connu garde son lien)
  ou en liens anonymes (N liens sans email), regroupés par lot, puis export CSV `email;lien;lot` pour l'outil de mailing.
- Date limite du test réglable (heure d'Abidjan) : après cette heure, les liens non ouverts affichent « Test clos » et le démarrage est refusé côté serveur ; un test commencé avant la limite peut être terminé.
- Tableau des candidats : email d'envoi et lot, nom et numéro déclarés, statut (non ouvert / en cours et verrouillé / rendu), score QCM, score des ouvertes, total, décision (seuils du document), alertes (Q4 éliminatoire, Q5 forte), sorties d'onglet, envoi automatique, hors délai.
- Fiche candidat : copie complète, avis IA par question ouverte avec justification, notation manuelle qui prime sur l'IA, relance de la notation IA, déverrouillage du lien ou nouvelle tentative, suppression.
- Export CSV des résultats et CSV des liens (compatibles Excel), filtrables par lot.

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
| `DEEPSEEK_API_KEY` | Clé API DeepSeek pour la notation IA des questions ouvertes |
| `DEEPSEEK_MODEL` | Facultatif, modèle utilisé (`deepseek-chat` par défaut) |
| `DEEPSEEK_BASE_URL` | Facultatif, URL de l'API (`https://api.deepseek.com` par défaut) |
| `APP_URL` | URL publique de l'application, utilisée pour générer les liens candidats |

### Base de données

Les données (liens, identités déclarées, réponses, notes, alertes) sont stockées dans le fichier SQLite
`data/preselect.db`, créé automatiquement au premier démarrage. Il s'ouvre avec un outil comme
DB Browser for SQLite pour consultation.

Une migration vers Supabase (PostgreSQL) est prête dans l'historique git, étiquetée `migration-supabase`
(schéma dans `supabase/schema.sql`). Pour basculer le jour venu :

```powershell
git checkout migration-supabase -- lib/db.ts lib/links.ts lib/candidate-actions.ts lib/admin-actions.ts lib/grader.ts scripts/generer-liens.ts package.json package-lock.json .env.example README.md
```

puis `npm install` et renseigner `DATABASE_URL` avec la chaîne « Transaction pooler » du projet Supabase.

Lancer en développement :

```powershell
npm run dev
```

Puis ouvrir http://localhost:3000/admin.

## Générer les liens pour l'envoi en masse

Deux façons d'obtenir les liens uniques (identiques dans le résultat) :

**Par script**, à partir d'un fichier d'emails (CSV exporté de l'outil de mailing ou un email par ligne ;
seul le premier email de chaque ligne est retenu, les lignes sans email sont ignorées) :

```powershell
npm run liens -- --fichier emails.csv --lot "Vague 1"
```

ou sans emails, pour N liens anonymes :

```powershell
npm run liens -- --nombre 500 --lot "Vague 1"
```

Le script écrit `liens-<date>.csv` (colonnes `email;lien;lot`) et utilise `APP_URL` de `.env.local` pour
construire les liens : vérifier qu'elle pointe bien vers l'URL publique avant de générer la vraie vague.
Relancer le script avec le même fichier ne crée pas de doublon : un email déjà connu garde son lien.

**Depuis l'espace correcteur** : bloc « Générer des liens uniques » en haut de `/admin`, puis bouton
« Télécharger le CSV ».

**Dans l'outil de mailing** (Brevo, Mailchimp, Sendinblue…) : importer le CSV comme contacts avec un attribut
personnalisé `lien`, puis insérer la variable correspondante dans le modèle d'email (par exemple `{{ contact.LIEN }}`
dans Brevo). Chaque candidat reçoit ainsi son propre lien.

## Notation IA des questions ouvertes

À chaque soumission, les trois questions ouvertes (Q6, Q9, Q10) sont envoyées à DeepSeek
(`deepseek-chat`, API compatible OpenAI, sortie JSON forcée) avec la grille de notation du document. Le modèle renvoie, pour chaque question,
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

1. Créer une base Turso (https://turso.tech) et renseigner `DATABASE_URL` et `DATABASE_AUTH_TOKEN`, ou appliquer la migration Supabase décrite plus haut.
2. Déployer sur Vercel (ou tout hébergeur Node.js) avec les variables d'environnement ci-dessus et `APP_URL` = l'URL publique.
3. Vérifier qu'un lien candidat s'ouvre correctement sur mobile avant d'envoyer la première vague, et envoyer d'abord
   un lien de test à sa propre adresse depuis l'outil de mailing pour contrôler la variable `lien`.

Le contenu du test (questions, corrigé, grille des ouvertes, seuils, durée, nombre de sorties d'onglet tolérées)
est centralisé dans `lib/test-content.ts`.
