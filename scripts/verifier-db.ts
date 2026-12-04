/**
 * Vérifie la connexion à la base configurée dans .env.local (SQLite local ou Turso),
 * crée les tables si besoin et affiche un résumé.
 *
 *   npm run db:check
 */
import { closeDb, getDb } from "../lib/db";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL ?? "file:data/preselect.db";
  const kind = url.startsWith("file:") ? "SQLite local" : url.startsWith("libsql://") || url.startsWith("https://") ? "Turso (distant)" : "inconnue";
  console.log(`Base : ${kind} — ${url.replace(/\/\/[^@]*@/, "//***@")}`);
  if (kind === "Turso (distant)" && !process.env.DATABASE_AUTH_TOKEN) {
    console.warn("DATABASE_AUTH_TOKEN n'est pas défini : la connexion Turso sera refusée.");
  }

  const started = Date.now();
  const db = await getDb();
  const [c, s, settings] = await Promise.all([
    db.execute("SELECT COUNT(*) AS n FROM candidates"),
    db.execute("SELECT COUNT(*) AS n FROM submissions"),
    db.execute("SELECT key, value FROM settings"),
  ]);
  console.log(`Connexion OK en ${Date.now() - started} ms.`);
  console.log(`Candidats (liens) : ${Number(c.rows[0]?.n ?? 0)} · Tests rendus : ${Number(s.rows[0]?.n ?? 0)}`);
  for (const row of settings.rows) console.log(`Réglage ${row.key} = ${row.value}`);
  await closeDb();
}

main().catch((err) => {
  console.error("Échec de connexion :", err instanceof Error ? err.message : err);
  process.exit(1);
});
