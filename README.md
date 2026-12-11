# Test de présélection en ligne — Formation en alternance Vente BtoC

Application web du test de présélection (Elite Experience × Groupe Zino, Abidjan) :
les candidats reçoivent par email un lien unique (généré par script ou depuis l'espace correcteur,
puis envoyé par l'outil de mailing), passent le test sur leur téléphone, les QCM sont corrigés
automatiquement, les questions ouvertes sont notées par un agent IA (DeepSeek) selon la grille du
document de référence, et le correcteur retrouve notes, alertes et décision dans un espace dédié.

## Fonctionnalités

**Côté candidat** (`/t/<lien-unique>`)
- Date limite affichée dans les consignes ; passé ce délai, le lien affiche « Test clos ».
- Quota de recrutement (120 personnes par défaut) : dès que ce nombre de candidats retenus est atteint, le lien affiche « Test clos » et aucun test ne peut plus être commencé ; les consignes préviennent que les places sont limitées.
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
- Places à pourvoir réglables (120 par défaut, ou aucun quota) : compteur de retenus et barre de progression ; au quota atteint, le démarrage est refusé côté serveur, les tests en cours peuvent être terminés. Le compte suit les décisions actuelles (IA puis notes manuelles).
- Tableau des candidats : email d'envoi et lot, nom et numéro déclarés, statut (non ouvert / en cours et verrouillé / rendu), score QCM, score des ouvertes, total, décision (seuils du document), alertes (Q4 éliminatoire, Q5 forte), sorties d'onglet, envoi automatique, hors délai.
- Fiche candidat : copie complète, avis IA par question ouverte avec justification, notation manuelle qui prime sur l'IA, relance de la notation IA, déverrouillage du lien ou nouvelle tentative, suppression.
- Export CSV des résultats et CSV des liens (compatibles Excel), filtrables par lot.
- Convocations aux entretiens (`/admin/entretiens`) : planning des retenus en groupes de 20 par créneau de 1h30, enregistré en base, envoi des convocations par groupe depuis la plateforme, suivi par candidat, CSV pour les jurys.
- Confirmation de présence : deux boutons dans l'email de convocation, page de réponse sans connexion, tableau de bord présents / absents / sans réponse par groupe.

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
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Serveur d'envoi de la boîte de l'entreprise (emails d'invitation) |
| `MAIL_FROM`, `MAIL_FROM_NAME` | Adresse et nom d'expéditeur des invitations |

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

## Envoyer les invitations par email

`npm run envoyer` lit le fichier CSV des candidats admis (colonnes E-mail, Nom, Prénoms reconnues
automatiquement, séparateur `;` ou `,`), crée le lien unique de chaque personne dans la base et lui envoie
l'email d'invitation depuis la boîte de l'entreprise, via SMTP. Le texte de l'email est dans
`lib/invitation-email.ts` ; la date limite affichée est celle réglée dans l'espace correcteur.

1. Renseigner dans `.env.local` : `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`,
   `MAIL_FROM_NAME`, et `APP_URL` = l'URL publique (les liens envoyés pointent dessus).
2. Simuler, sans rien envoyer ni créer :

   ```powershell
   npm run envoyer -- --fichier candidats.csv --simuler
   ```

3. S'envoyer un email d'exemple (lien factice, aucun candidat contacté) :

   ```powershell
   npm run envoyer -- --fichier candidats.csv --test votre@adresse.com
   ```

4. Envoi réel, par exemple d'abord aux 20 premiers puis à tous :

   ```powershell
   npm run envoyer -- --fichier candidats.csv --lot "Vague 1" --limite 20
   ```

   ```powershell
   npm run envoyer -- --fichier candidats.csv --lot "Vague 1"
   ```

Chaque envoi est noté en base (« ✉️ envoyé le … » dans l'espace correcteur) : relancer la commande
n'envoie qu'aux personnes qui n'ont pas encore reçu l'email, ce qui permet de reprendre après une coupure
ou de réessayer les échecs. Un journal `envois-<date>.csv` (email, lien, statut, erreur) est écrit à la fin.
La même personne listée deux fois reçoit un seul email ; deux personnes différentes qui partagent un email
reçoivent chacune leur lien. Une pause de 1,5 s sépare les envois (`--delai` pour l'ajuster).

**Dans l'outil de mailing** (Brevo, Mailchimp, Sendinblue…) : importer le CSV comme contacts avec un attribut
personnalisé `lien`, puis insérer la variable correspondante dans le modèle d'email (par exemple `{{ contact.LIEN }}`
dans Brevo). Chaque candidat reçoit ainsi son propre lien.

## Convocations aux entretiens

Après le test, les candidats « Retenu en priorité » sont convoqués à un entretien par groupes de 20,
un créneau de 1h30 par groupe (8h30, 10h00, 11h30, pause de 13h à 14h, puis 14h00 et 15h30).
Les jours, les créneaux et la taille des groupes sont réglés en haut de `lib/entretiens.ts`.
Les candidats sont classés par note décroissante (à note égale, par ordre alphabétique) : les
meilleures notes forment le groupe 1.

### Depuis l'espace correcteur (`/admin/entretiens`)

1. **Générer le planning** : calcule les groupes à partir des retenus actuels (base de données, pas besoin
   d'export) et les enregistre dans la table `convocations`. Les groupes s'affichent avec jour, horaire,
   candidats, téléphone, email, note et état de la convocation. Un bouton « CSV du planning (jurys) » exporte
   la feuille d'émargement.
2. **M'envoyer un exemple** : reçoit la convocation telle que la verra un candidat du groupe choisi.
3. **Envoyer N convocation(s)**, groupe par groupe : un email par candidat (expéditeur `MAIL_FROM`), chaque envoi
   noté aussitôt en base. Un nouveau clic n'écrit qu'à ceux qui n'ont pas encore reçu leur convocation (échecs
   compris) ; « Renvoyer à tous » force un nouvel envoi après confirmation.

4. **Réponses des candidats** : l'email contient deux boutons, « Je confirme ma présence » et « Je ne pourrai pas
   venir », qui ouvrent une page personnelle (`/presence/<jeton signé>`, sans connexion) où le candidat valide sa
   réponse d'un clic, modifiable jusqu'au jour de l'entretien. La page Entretiens affiche un tableau de bord
   (présents confirmés, absents, sans réponse, globalement et par groupe) et une colonne « Présence » par candidat ;
   le CSV des jurys reprend la réponse dans une colonne « Confirmation ». Un « absent » ne libère pas sa place
   automatiquement : c'est au correcteur de décider (mettre à jour le planning ne touche pas aux convoqués).
5. **Réorganiser selon les réponses** (bouton dans « Réponses des candidats ») : reclasse tout le planning avec
   les candidats qui ont confirmé en premier (groupe 1, 2…), puis ceux sans réponse, puis ceux qui ont annoncé
   leur absence en dernier ; dans chaque catégorie, l'ordre des notes est conservé. Les réponses et les dates
   d'envoi sont gardées. Un convoqué dont le créneau change passe « à prévenir » : le bouton d'envoi de son
   groupe lui adresse l'email « nouveau créneau » (ancien créneau rappelé, boutons de présence inclus) et
   l'affiche ensuite « nouveau créneau envoyé le… ». Les absents déplacés ne sont pas recontactés, sauf s'ils
   changent d'avis depuis leur page de réponse (ils redeviennent alors « à prévenir »). La page indique avant
   le clic combien de convoqués changeraient de créneau ; « M'envoyer un exemple » permet de voir les deux
   emails. Réorganiser plusieurs fois ne renvoie rien à ceux dont le créneau revient à celui déjà communiqué.

Règles : un candidat **déjà convoqué garde son groupe et son horaire** quoi qu'il arrive (changement de note,
décision modifiée) ; « Mettre à jour le planning » ne recalcule que les places non encore envoyées et signale
les nouveaux retenus à placer, les retenus sans adresse email (à contacter autrement) et les convoqués qui ne
sont plus « retenu ». Les variables SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`,
`MAIL_FROM_NAME`) doivent être définies sur Vercel ; la page le rappelle si l'une manque.

### En ligne de commande (alternative)

Les scripts ci-dessous font la même chose depuis l'export CSV des résultats, avec leur propre journal
(`convocations/journal-convocations.csv`), indépendant de la base : n'utilisez pas les deux canaux pour un
même groupe, sinon des candidats recevraient deux convocations.

1. Exporter les résultats depuis `/admin` (« Exporter CSV ») et placer le fichier dans `convocations/`
   (dossier exclu de git : il contient des données personnelles).
2. Générer le planning pour les jurys (`convocations/planning-entretiens.csv`, avec une colonne « Présent ») :

   ```powershell
   npm run planning -- --fichier convocations/preselection-AAAA-MM-JJ.csv
   ```

3. Envoyer les convocations par email, avec le même système que les invitations (SMTP de `.env.local`) :

   ```powershell
   npm run convoquer -- --fichier convocations/preselection-AAAA-MM-JJ.csv --simuler
   npm run convoquer -- --fichier convocations/preselection-AAAA-MM-JJ.csv --test votre@adresse.com
   npm run convoquer -- --fichier convocations/preselection-AAAA-MM-JJ.csv --limite 5
   npm run convoquer -- --fichier convocations/preselection-AAAA-MM-JJ.csv
   ```

   `--simuler` n'envoie rien et écrit un aperçu de l'email dans `convocations/apercu-convocation.html` ;
   `--groupe N` limite l'envoi à un groupe. Chaque email est personnalisé (nom, groupe, jour, horaire) à
   partir du modèle de `lib/convocation-email.ts`. Tant que ce modèle contient « À COMPLÉTER »,
   l'envoi réel est refusé.

Chaque envoi est noté aussitôt dans `convocations/journal-convocations.csv` : relancer la commande
n'envoie qu'aux candidats qui n'ont pas encore reçu leur convocation (`--forcer` pour renvoyer).

### Session de rattrapage : relance des absents et des sans-réponse

Après les entretiens, les convoqués absents ou restés sans réponse peuvent être relancés pour une nouvelle journée
(le dernier jour de `JOURS_ENTRETIEN` dans `lib/entretiens.ts`, même lieu), à partir d'une feuille exportée en CSV
avec les colonnes Nom, Email et Statut (« Absent » / « Sans réponse ») :

```powershell
npm run relance -- --fichier candidats-relance.csv --simuler
npm run relance -- --fichier candidats-relance.csv --test votre@adresse.com
npm run relance -- --fichier candidats-relance.csv --limite 5
npm run relance -- --fichier candidats-relance.csv
```

Le script place chaque candidat sur ce jour dans la table `convocations`, **en attente de créneau**, puis lui envoie
l'email de `lib/relance-email.ts` avec les boutons « Je confirme ma présence » / « Je ne pourrai pas venir ».
L'email n'annonce que la journée et les créneaux ouverts (autant que nécessaire pour le nombre de relancés) :
**le créneau est attribué au clic « Je confirme », dans l'ordre des confirmations** (les 20 premiers à 8h30, les 20
suivants à 10h00, etc.). Le candidat voit son horaire sur sa page de réponse et le reçoit par email ; s'il se désiste
ensuite, sa place est libérée. Dans `/admin/entretiens`, la section « Session de rattrapage » liste ceux qui n'ont
pas encore de créneau, et les confirmés apparaissent dans les groupes du jour (CSV des jurys compris).

`--simuler` n'écrit rien et produit `convocations/apercu-relance.html` ; `--statut absent` ou `--statut sans_reponse`
limite l'envoi à une catégorie ; relancer la commande n'écrit qu'à ceux qui n'ont pas encore reçu la relance
(`--forcer` pour renvoyer), jamais à ceux qui ont déjà confirmé. « Mettre à jour le planning » et « Réorganiser selon
les réponses » ne touchent pas aux candidats de la session de rattrapage.

## Réponse négative : remercier les candidats « Liste d'attente » et « Non retenu »

Un email de remerciement par personne (modèle dans `lib/remerciement-email.ts`, objet
« Réponse à votre candidature — Elite Experience Group »), envoyé depuis la boîte de
l'entreprise. Les destinataires sont lus dans la base : tous les candidats dont la décision
actuelle du test est « Liste d'attente » ou « Non retenu », **sauf** ceux qui figurent dans
un planning d'entretien (ils ne reçoivent jamais de réponse négative).

```bash
npm run remercier -- --simuler            # liste les destinataires, écrit convocations/apercu-remerciement.html
npm run remercier -- --test moi@exemple.com   # un seul email d'exemple, aucun candidat contacté
npm run remercier -- --decision attente   # seulement la liste d'attente (ou non_retenu)
npm run remercier                         # envoi réel, ~3 s entre deux emails
```

Chaque envoi est noté dans `candidates.thanked_at` : la page `/admin` affiche
« ✉️ réponse envoyée » sous la décision, et relancer la commande n'écrit qu'à ceux qui n'ont
pas encore reçu l'email (`--forcer` pour renvoyer). Journal : `envois-remerciements-<date>.csv`.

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

## Mise en production (Vercel + Turso)

Le fichier SQLite local ne fonctionne pas sur Vercel (système de fichiers en lecture seule et éphémère) :
en production, la base est hébergée sur Turso, qui parle le même SQLite. Aucun changement de code.

1. **Créer la base Turso** sur https://turso.tech : *Create Database*, région proche (par exemple `fra` ou `lhr`).
   Récupérer l'URL `libsql://<nom>-<org>.turso.io` et créer un jeton (*Generate Token*, lecture-écriture).
2. **Tester en local** : mettre ces deux valeurs dans `.env.local` (`DATABASE_URL`, `DATABASE_AUTH_TOKEN`) puis :

   ```powershell
   npm run db:check
   ```

   Le script se connecte, crée les tables si besoin et affiche le nombre de liens et de tests.
3. **Variables sur Vercel** (*Project > Settings > Environment Variables*, environnement Production) :
   `ADMIN_PASSWORD`, `SESSION_SECRET`, `DATABASE_URL`, `DATABASE_AUTH_TOKEN`, `DEEPSEEK_API_KEY`,
   `APP_URL` (l'URL publique Vercel, sans `/` final). Sans guillemets ni espace en fin de valeur.
4. **Redéployer** après tout ajout ou changement de variable (*Deployments > ⋯ > Redeploy*) : Vercel n'injecte
   les variables que dans les déploiements lancés ensuite.
5. Se connecter à `/admin`, fixer la date limite, générer les liens (depuis l'admin ou avec `npm run liens`,
   `.env.local` pointant alors sur Turso pour que les liens soient créés dans la base de production).
6. Vérifier qu'un lien candidat s'ouvre correctement sur mobile avant d'envoyer la première vague, et envoyer d'abord
   un lien de test à sa propre adresse depuis l'outil de mailing pour contrôler la variable `lien`.

Les données de test locales (fichier `data/preselect.db`) ne sont pas copiées vers Turso : la base de production
démarre vide.

Le contenu du test (questions, corrigé, grille des ouvertes, seuils, durée, nombre de sorties d'onglet tolérées)
est centralisé dans `lib/test-content.ts`.
