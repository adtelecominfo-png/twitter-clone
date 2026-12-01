import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Deliberate allowlist: no Replit config, agent files, uploads, secrets or node_modules.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "generated-artifacts", "runsecrets-github");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const frontend = "artifacts/runsecrets";
const entries = [
  `${frontend}/src`, `${frontend}/public`, `${frontend}/index.html`,
  `${frontend}/tailwind.config.js`, `${frontend}/postcss.config.js`,
  `${frontend}/.eslintrc.cjs`, `${frontend}/.env.example`,
  "supabase/migrations", "supabase/templates", "supabase/README.md", "LICENSE",
];
for (const entry of entries) {
  const target = path.join(out, entry.replace(frontend, "frontend"));
  await mkdir(path.dirname(target), { recursive: true });
  await cp(path.join(root, entry), target, { recursive: true, force: true });
}
// Export only the original application, not unused scaffold components or workspace tooling.
for (const entry of ["components/ui", "components/error-boundary.tsx", "pages/not-found.tsx", "hooks/use-mobile.tsx", "hooks/use-toast.ts", "lib/utils.ts"]) {
  await rm(path.join(out, "frontend/src", entry), { recursive: true, force: true });
}
const workspacePackage = JSON.parse(await readFile(path.join(root, frontend, "package.json"), "utf8"));
const names = ["@supabase/supabase-js", "@tanstack/react-query", "react", "react-dom", "react-hot-toast", "react-icons", "react-router-dom", "@vitejs/plugin-react", "vite", "tailwindcss", "postcss", "autoprefixer", "daisyui"];
const catalog = { vite: "^7.3.8", "@vitejs/plugin-react": "^5.0.4" };
const dependencies = Object.fromEntries(names.map((name) => [name, workspacePackage.devDependencies[name] === "catalog:" ? catalog[name] : workspacePackage.devDependencies[name]]));
await writeFile(path.join(out, "frontend/package.json"), JSON.stringify({
  name: "runsecrets", private: true, version: "1.0.0", type: "module",
  scripts: { dev: "vite --host 0.0.0.0", build: "vite build", preview: "vite preview --host 0.0.0.0" },
  devDependencies: dependencies,
}, null, 2) + "\n");
await writeFile(path.join(out, "frontend/vite.config.js"), `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({ plugins: [react()], server: { host: "0.0.0.0" } });
`);
await writeFile(path.join(out, ".gitignore"), "node_modules/\ndist/\n.env\n.env.*\n!.env.example\n");
await writeFile(path.join(out, "README.md"), `# RUNSecrets

Student conversations with anonymous public identities, built with React and Supabase.

## Run

Use Node.js 22.12 or newer. Install the frontend dependencies with \`npm install --prefix frontend\`, then run \`npm run dev --prefix frontend\`.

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
