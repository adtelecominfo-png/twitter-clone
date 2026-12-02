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
  "supabase/config.toml", "supabase/migrations", "supabase/functions", "supabase/templates", "supabase/README.md", "LICENSE",
];
for (const entry of entries) {
  const target = path.join(out, entry.startsWith(`${frontend}/`) ? entry.replace(frontend, "frontend") : entry);
  await mkdir(path.dirname(target), { recursive: true });
  await cp(path.join(root, entry), target, { recursive: true, force: true });
}
// Export only the original application, not unused scaffold components or workspace tooling.
for (const entry of ["components/ui", "components/error-boundary.tsx", "pages/not-found.tsx", "hooks/use-mobile.tsx", "hooks/use-toast.ts", "lib/utils.ts"]) {
  await rm(path.join(out, "frontend/src", entry), { recursive: true, force: true });
}

// Include the separate browser-only staff app, but never its Replit metadata or
// workspace dependencies. The staff backend remains the existing Supabase project.
const admin = "artifacts/runsecrets-admin";
const adminFiles = [
  "index.html",
  "public/favicon.svg",
  "public/runsecrets.svg",
  "src/App.tsx",
  "src/main.tsx",
  "src/index.css",
  "src/admin-theme.css",
  "src/components/AdminConsole.tsx",
  "src/components/AuthGate.tsx",
  "src/components/error-boundary.tsx",
  "src/lib/adminApi.ts",
  "src/lib/supabase.ts",
];
for (const entry of adminFiles) {
  const target = path.join(out, "admin", entry);
  await mkdir(path.dirname(target), { recursive: true });
  await cp(path.join(root, admin, entry), target, { recursive: true, force: true });
}
await writeFile(path.join(out, "admin/package.json"), JSON.stringify({
  name: "runsecrets-admin",
  private: true,
  version: "1.0.0",
  type: "module",
  scripts: { dev: "vite --host 0.0.0.0", build: "vite build", preview: "vite preview --host 0.0.0.0" },
  dependencies: {
    "@supabase/supabase-js": "^2.120.0",
    "@tailwindcss/typography": "^0.5.15",
    "@tailwindcss/vite": "^4.1.14",
    "@vitejs/plugin-react": "^5.0.4",
    "lucide-react": "^0.545.0",
    "react": "19.1.0",
    "react-dom": "19.1.0",
    "tailwindcss": "^4.1.14",
    "tw-animate-css": "^1.4.0",
    "vite": "^7.3.8",
    "wouter": "^3.3.5",
  },
}, null, 2) + "\n");
await writeFile(path.join(out, "admin/vite.config.js"), `import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
const base = process.env.BASE_PATH || "/runsecrets-admin/";
export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(process.cwd(), "src") } },
  server: { host: "0.0.0.0", allowedHosts: true },
  preview: { host: "0.0.0.0", allowedHosts: true },
  build: { outDir: "dist", emptyOutDir: true },
});
`);
await writeFile(path.join(out, "admin/.env.example"), `VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
`);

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
const base = process.env.BASE_PATH || "/";
export default defineConfig({
  base,
  plugins: [react()],
  server: { host: "0.0.0.0", allowedHosts: true },
  preview: { host: "0.0.0.0", allowedHosts: true },
});
`);
await writeFile(path.join(out, ".gitignore"), "node_modules/\ndist/\n.env\n.env.*\n!.env.example\n");
await writeFile(path.join(out, "README.md"), `# RUNSecrets

Student conversations with anonymous public identities, built with React and Supabase.

## Student website

Use Node.js 22.12 or newer. Install the frontend dependencies with \`npm install --prefix frontend\`, then run \`npm run dev --prefix frontend\`.

Follow \`supabase/README.md\` to apply the database migration and configure authentication. Set \`VITE_SUPABASE_URL\` and \`VITE_SUPABASE_PUBLISHABLE_KEY\` in your host's build environment, or in \`frontend/.env.local\` for local development. The staff console uses the same two public build-time values. Never commit a service-role key.

## Staff console

Install its dependencies with \`npm install --prefix admin\`, then run \`npm run dev --prefix admin\`. The staff console uses the same public Supabase URL and publishable key. Only approved staff accounts with verified TOTP MFA can access it; the database enforces those roles and writes an audit trail.

## Build and host

Build both sites with \`npm run build --prefix frontend\` and \`npm run build --prefix admin\`. Publish the student site at the host root and the contents of \`admin/dist\` under \`runsecrets-admin/\`. Configure an SPA rewrite for each app. For GitHub Pages project sites, set \`BASE_PATH\` to \`/<repository>/\` for the student site and \`/<repository>/runsecrets-admin/\` for the staff console before each build.

GitHub Pages project sites need their repository base path and SPA route fallback configured before deployment. This export does not publish or push to any remote.

This folder is a source-only export. Replit configuration, agent files, local uploads, dependencies and secrets are excluded.
`);
const exported = await readdir(out);
console.log(`Created source-only GitHub export: ${path.relative(root, out)}`);
console.log(`Top-level files: ${exported.join(", ")}`);
console.log("No remote repository was changed.");
