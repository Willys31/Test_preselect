/**
 * Contenu du test de présélection (Formation en alternance Vente BtoC,
 * Elite Experience / Groupe Zino) et règles de correction, transcrits
 * depuis le document de référence.
 */

export const TEST_TITLE = "Test de présélection — Formation en alternance Vente BtoC";
export const TEST_SUBTITLE =
  "Formation théorique : Elite Experience | Alternance pratique : Groupe Zino (Abidjan)";

/** Durée du test en secondes (10 minutes). */
export const TEST_DURATION_SECONDS = 10 * 60;
/** Tolérance accordée au-delà de la durée pour laisser la soumission automatique aboutir. */
export const GRACE_SECONDS = 30;
/** Nombre de sorties d'onglet tolérées avant l'envoi automatique du test. */
export const MAX_TAB_SWITCHES = 2;

export type McqQuestionId = "q1" | "q2" | "q3" | "q4" | "q5" | "q7" | "q8";
export type OpenQuestionId = "q6" | "q9" | "q10";
export type QuestionId = McqQuestionId | OpenQuestionId;
export type Axis = "Logique" | "Savoir-être" | "Vente BtoC";

export type McqQuestion = {
  id: McqQuestionId;
  kind: "mcq";
  number: number;
  axis: Axis;
  text: string;
  options: { key: "A" | "B" | "C" | "D"; text: string }[];
  correct: "A" | "B" | "C" | "D";
  competence: string;
};

export type OpenQuestion = {
  id: OpenQuestionId;
  kind: "open";
  number: number;
  axis: Axis;
  text: string;
  rubric: { full: string; half: string; zero: string };
};

export type Question = McqQuestion | OpenQuestion;

export const PARTS = [
  { title: "Partie 1 — Logique et bon sens", points: 3, ids: ["q1", "q2", "q3"] },
  { title: "Partie 2 — Savoir-être et posture professionnelle", points: 3, ids: ["q4", "q5", "q6"] },
  { title: "Partie 3 — Savoir-faire commercial BtoC", points: 4, ids: ["q7", "q8", "q9", "q10"] },
] as const;

export const QUESTIONS: Question[] = [
  {
    id: "q1",
    kind: "mcq",
    number: 1,
    axis: "Logique",
    text:
      "Vous ouvrez une boutique à 9h00. Avant l'arrivée des clients, vous devez faire trois tâches : nettoyer le sol, allumer les lumières et ranger les cartons au sol. On vous donne deux règles : il faut nettoyer le sol avant de ranger les cartons, et il faut allumer les lumières avant de nettoyer le sol. Dans quel ordre devez-vous faire ces trois tâches ?",
    options: [
      { key: "A", text: "Nettoyer le sol → Allumer les lumières → Ranger les cartons" },
      { key: "B", text: "Allumer les lumières → Nettoyer le sol → Ranger les cartons" },
      { key: "C", text: "Ranger les cartons → Allumer les lumières → Nettoyer le sol" },
      { key: "D", text: "Allumer les lumières → Ranger les cartons → Nettoyer le sol" },
    ],
    correct: "B",
    competence: "Respect d'une chronologie logique simple (allumer → nettoyer → ranger).",
  },
  {
    id: "q2",
    kind: "mcq",
    number: 2,
    axis: "Logique",
    text:
      "Trois collègues — Aminata, Koffi et Moussa — travaillent dans trois boutiques différentes : une au Plateau, une à Marcory et une à Cocody. On sait que : Aminata ne travaille pas au Plateau, et Koffi travaille à Cocody. Où travaille Moussa ?",
    options: [
      { key: "A", text: "À Cocody" },
      { key: "B", text: "À Marcory" },
      { key: "C", text: "Au Plateau" },
      { key: "D", text: "On ne peut pas savoir" },
    ],
    correct: "C",
    competence:
      "Déduction par élimination : Koffi = Cocody, Aminata ≠ Plateau donc Marcory, Moussa = Plateau.",
  },
  {
    id: "q3",
    kind: "mcq",
    number: 3,
    axis: "Logique",
    text:
      "Dans une boutique, deux règles sont toujours respectées : 1) Tous les articles en promotion ont une étiquette rouge. 2) Aucun article de la nouvelle collection n'a d'étiquette rouge. Un client tient un article qui n'a pas d'étiquette rouge. Que pouvez-vous affirmer avec certitude ?",
    options: [
      { key: "A", text: "Cet article fait forcément partie de la nouvelle collection." },
      { key: "B", text: "Cet article n'est pas en promotion." },
      { key: "C", text: "Cet article est forcément en promotion." },
      { key: "D", text: "Cet article est le plus cher de la boutique." },
    ],
    correct: "B",
    competence:
      "Déduction logique (piège en A) : sans étiquette rouge, l'article n'est pas en promotion, mais n'est pas forcément de la nouvelle collection.",
  },
  {
    id: "q4",
    kind: "mcq",
    number: 4,
    axis: "Savoir-être",
    text:
      "Un matin, vous êtes bloqué dans un gros embouteillage et vous comprenez que vous aurez 20 minutes de retard à l'ouverture. Quelle est la meilleure réaction ?",
    options: [
      { key: "A", text: "Ne rien dire et essayer d'arriver le plus vite possible sans prévenir." },
      {
        key: "B",
        text: "Prévenir immédiatement votre responsable par téléphone ou message en indiquant votre heure d'arrivée estimée.",
      },
      { key: "C", text: "Demander à un collègue de dire que vous étiez déjà là." },
      { key: "D", text: "Rentrer chez vous pour éviter les reproches." },
    ],
    correct: "B",
    competence:
      "Fiabilité et transparence. Alerte éliminatoire si C (mensonge) ou D (abandon de poste).",
  },
  {
    id: "q5",
    kind: "mcq",
    number: 5,
    axis: "Savoir-être",
    text:
      "Un client arrive très énervé et parle fort parce que le produit qu'il a acheté la veille présente un défaut. Il y a d'autres clients dans la boutique et votre responsable de zone est présent. Comment réagissez-vous en premier ?",
    options: [
      { key: "A", text: "Vous lui dites de baisser le ton, sinon vous refusez de l'aider." },
      {
        key: "B",
        text: "Vous lui répondez que ce n'est pas de votre faute car ce n'est pas vous qui l'avez servi hier.",
      },
      {
        key: "C",
        text: "Vous restez calme, vous l'écoutez sans l'interrompre et vous lui montrez que vous allez chercher une solution.",
      },
      { key: "D", text: "Vous allez chercher votre manager." },
    ],
    correct: "C",
    competence:
      "Maîtrise de soi et écoute active en premier réflexe, avant d'impliquer le manager si besoin. Alerte forte si A (agressivité).",
  },
  {
    id: "q6",
    kind: "open",
    number: 6,
    axis: "Savoir-être",
    text:
      "Pendant une heure calme, il n'y a aucun client dans la boutique et vous avez déjà terminé votre tâche principale. Que faites-vous pendant ce temps libre ?",
    rubric: {
      full:
        "Propose au moins une action utile et proactive : ranger/nettoyer les rayons, vérifier les étiquettes ou stocks, apprendre les produits, aider un collègue ou demander au responsable.",
      half:
        "Reste disponible et attentif aux clients, mais sans prise d'initiative concrète (« je reste debout prêt à accueillir »).",
      zero:
        "Passivité ou attitude non professionnelle (« je regarde mon téléphone », « je m'assois », « je discute », « je ne fais rien »).",
    },
  },
  {
    id: "q7",
    kind: "mcq",
    number: 7,
    axis: "Vente BtoC",
    text:
      "Un client entre dans la boutique et regarde les rayons tranquillement. Quelle est la meilleure façon de l'aborder ?",
    options: [
      {
        key: "A",
        text: "Le suivre de près pour être sûr qu'il ne manque de rien et se sente important.",
      },
      {
        key: "B",
        text: "Lui sourire, lui dire bonjour chaleureusement, puis le laisser regarder quelques instants avant de lui proposer votre aide.",
      },
      { key: "C", text: "Rester derrière la caisse et attendre qu'il vienne vous poser une question." },
      { key: "D", text: "Lui proposer immédiatement l'article le plus cher de la boutique." },
    ],
    correct: "B",
    competence: "Sens de l'accueil : chaleureux, disponible mais non intrusif (piège en A).",
  },
  {
    id: "q8",
    kind: "mcq",
    number: 8,
    axis: "Vente BtoC",
    text:
      "Un client vous dit : « Je cherche un cadeau pour l'anniversaire de ma mère. » Quelle est la meilleure question à lui poser en premier ?",
    options: [
      { key: "A", text: "« Quel est votre budget ? »" },
      { key: "B", text: "« Est-ce que vous aimez ce modèle-là ? »" },
      { key: "C", text: "« Qu'est-ce qu'elle aime en général ? »" },
      { key: "D", text: "« Vous comptez acheter aujourd'hui ou vous regardez juste ? »" },
    ],
    correct: "C",
    competence:
      "Découverte du besoin (goûts) avant d'aborder le budget (réponse A trop directe en premier contact).",
  },
  {
    id: "q9",
    kind: "open",
    number: 9,
    axis: "Vente BtoC",
    text:
      "Un client hésite devant un article et vous dit : « C'est un peu cher pour moi. » Que lui répondez-vous ?",
    rubric: {
      full:
        "Reste courtois, valorise la qualité/durabilité de l'article OU questionne le budget pour proposer une alternative adaptée sans juger le client.",
      half:
        "Réponse polie mais très courte ou incomplète (« je vous montre un article moins cher » sans chercher à comprendre le besoin).",
      zero:
        "Réponse sèche, défensive (« c'est le prix, je n'y peux rien »), moqueuse, ou promesse de remise non autorisée.",
    },
  },
  {
    id: "q10",
    kind: "open",
    number: 10,
    axis: "Vente BtoC",
    text: "Selon vous, quelle est la différence entre un vendeur moyen et un très bon vendeur ?",
    rubric: {
      full:
        "Met en avant l'écoute, le conseil adapté au besoin, l'accueil/sourire et la satisfaction ou fidélisation du client.",
      half:
        "Réponse générale ou partielle (« un bon vendeur est gentil », « il vend beaucoup ») sans mentionner l'écoute ni le conseil.",
      zero:
        "Réponse centrée sur la pression ou la manipulation (« il force le client à acheter »), hors sujet ou incompréhensible.",
    },
  },
];

export const MCQ_QUESTIONS = QUESTIONS.filter((q): q is McqQuestion => q.kind === "mcq");
export const OPEN_QUESTIONS = QUESTIONS.filter((q): q is OpenQuestion => q.kind === "open");
export const OPEN_IDS = OPEN_QUESTIONS.map((q) => q.id);

export function getQuestion(id: QuestionId): Question {
  const q = QUESTIONS.find((x) => x.id === id);
  if (!q) throw new Error(`Question inconnue : ${id}`);
  return q;
}

/** Réponses du candidat : lettre pour les QCM, texte libre pour les ouvertes. */
export type Answers = Partial<Record<QuestionId, string>>;

export type OpenScore = 0 | 0.5 | 1;

export type OpenGrade = {
  score: OpenScore;
  justification: string;
  /** Vrai si la réponse déclenche une alerte (attitude non professionnelle, manipulation...). */
  alert: boolean;
};

export type OpenGrades = Record<OpenQuestionId, OpenGrade>;

export type Alert = {
  level: "eliminatoire" | "forte" | "info";
  questionId: QuestionId;
  message: string;
};

/** Corrige les 7 QCM : 1 point par bonne réponse. */
export function scoreMcq(answers: Answers): { score: number; details: Record<McqQuestionId, boolean> } {
  let score = 0;
  const details = {} as Record<McqQuestionId, boolean>;
  for (const q of MCQ_QUESTIONS) {
    const ok = (answers[q.id] ?? "").toUpperCase() === q.correct;
    details[q.id] = ok;
    if (ok) score += 1;
  }
  return { score, details };
}

/** Alertes issues des QCM (règles du document). */
export function detectMcqAlerts(answers: Answers): Alert[] {
  const alerts: Alert[] = [];
  const q4 = (answers.q4 ?? "").toUpperCase();
  if (q4 === "C") {
    alerts.push({ level: "eliminatoire", questionId: "q4", message: "Q4 : réponse C (mensonge)." });
  } else if (q4 === "D") {
    alerts.push({ level: "eliminatoire", questionId: "q4", message: "Q4 : réponse D (abandon de poste)." });
  }
  if ((answers.q5 ?? "").toUpperCase() === "A") {
    alerts.push({ level: "forte", questionId: "q5", message: "Q5 : réponse A (agressivité envers le client)." });
  }
  return alerts;
}

export type DecisionCode = "retenu" | "attente" | "non_retenu";

export const DECISION_LABEL: Record<DecisionCode, string> = {
  retenu: "Retenu en priorité",
  attente: "Liste d'attente",
  non_retenu: "Non retenu",
};

/** Seuils de décision du document (note sur 10). */
export function decide(total: number, alerts: Alert[]): { code: DecisionCode; reason: string } {
  if (alerts.some((a) => a.level === "eliminatoire")) {
    return { code: "non_retenu", reason: "Alerte éliminatoire (Q4)." };
  }
  if (total >= 7.5) {
    return { code: "retenu", reason: "Bon potentiel logique et posture orientée client. À convoquer en entretien." };
  }
  if (total >= 5.5) {
    return {
      code: "attente",
      reason: "Potentiel correct à confirmer à l'oral (vérifier la motivation et la clarté d'expression).",
    };
  }
  return {
    code: "non_retenu",
    reason: "Écart trop important sur la logique de base ou les réflexes de relation client.",
  };
}

export function sumOpenGrades(grades: Partial<Record<OpenQuestionId, { score: OpenScore }>> | null): number | null {
  if (!grades) return null;
  let total = 0;
  for (const id of OPEN_IDS) {
    const g = grades[id];
    if (!g) return null;
    total += g.score;
  }
  return total;
}

export function formatScore(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}
