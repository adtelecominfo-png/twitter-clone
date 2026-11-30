import { cp, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Deliberate allowlist: no Replit config, agent files, uploads, secrets or node_modules.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "generated-artifacts", "runsecrets-github");
await mkdir(out, { recursive: true });
const entries = [
  "frontend/src", "frontend/public", "frontend/index.html",
  "frontend/package.json", "frontend/package-lock.json",
  "frontend/vite.config.js", "frontend/tailwind.config.js",
  "frontend/postcss.config.js", "frontend/.eslintrc.cjs",
  "frontend/.env.example", "supabase/migrations", "supabase/templates", "supabase/README.md", "LICENSE",
];
for (const entry of entries) {
  const target = path.join(out, entry);
  await mkdir(path.dirname(target), { recursive: true });
  await cp(path.join(root, entry), target, { recursive: true, force: true });
}
await writeFile(path.join(out, ".gitignore"), "node_modules/\ndist/\n.env\n.env.*\n!.env.example\n");
await writeFile(path.join(out, "README.md"), `# RUNSecrets

Student conversations with anonymous public identities, built with React and Supabase.

## Run

Use Node.js 22 or newer. Install the frontend dependencies with \`npm ci --prefix frontend\`, then run \`npm run dev --prefix frontend\`.

Follow \`supabase/README.md\` to apply the database migration and configure authentication. Set the public Supabase URL and publishable key in your host's environment, or in \`frontend/.env.local\` for local development. Never commit a service-role key.

## Build and host

Run \`npm run build --prefix frontend\`. Publish only \`frontend/dist\` to your static host. Configure an SPA rewrite to \`index.html\` for app routes. Supabase hosts the database, authentication and media separately.

GitHub Pages project sites need their repository base path and SPA route fallback configured before deployment. This export does not publish or push to any remote.

This folder is a source-only export. Replit configuration, agent files, local uploads, dependencies and secrets are excluded.
`);
const exported = await readdir(out);
console.log(`Created source-only GitHub export: ${path.relative(root, out)}`);
console.log(`Top-level files: ${exported.join(", ")}`);
console.log("No remote repository was changed.");
