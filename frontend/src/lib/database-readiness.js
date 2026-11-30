const missingSchemaCodes = new Set(["PGRST205", "PGRST200", "42P01"]);

export async function checkDatabaseReadiness(db) {
  try {
    const checks = await Promise.all(
      ["profiles", "posts", "communities"].map((table) => db.from(table).select("id").limit(0)),
    );
    if (checks.some(({ error }) => missingSchemaCodes.has(error?.code))) return "missing_schema";
    if (checks.some(({ error }) => error)) return "unavailable";
    return "ready";
  } catch {
    return "unavailable";
  }
}

export async function requireDatabaseReady(db) {
  const status = await checkDatabaseReadiness(db);
  if (status === "missing_schema") {
    throw new Error("Database setup is needed before accounts can be created. The site owner must apply the RUNSecrets database migration.");
  }
  if (status !== "ready") throw new Error("We could not verify the account service. Please try again later.");
}
