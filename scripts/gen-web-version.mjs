// gen-web-version.mjs — grava <outDir>/version.json no build do web (host
// estático, ex.: Cloudflare Workers), pra dar pra confirmar DE FORA qual commit
// está no ar — o equivalente web do `version` em /api/health da API. É o que o
// bloco "App" do `yarn monitor-status` lê.
//
// Roda no `yarn build:web` (package.json raiz), DEPOIS do turbo e FORA da task
// cacheada — então sempre pega o WORKERS_CI_COMMIT_SHA do build atual.
// Uso: node scripts/gen-web-version.mjs <outDir>   (ex.: apps/web/dist)
import { writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const outDir = process.argv[2];
if (!outDir) {
  console.error("uso: node scripts/gen-web-version.mjs <outDir>");
  process.exit(1);
}

const gitSha = () => {
  try {
    return execSync("git rev-parse HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
};

// Um build disparado à mão pode trazer o nome da branch no lugar do commit.
const ciSha = process.env.WORKERS_CI_COMMIT_SHA ?? "";

const version = {
  // O Cloudflare Workers injeta WORKERS_CI_COMMIT_SHA/BRANCH no build. Fallback p/
  // git (build local) ou "unknown".
  commit: /^[0-9a-f]{40}$/.test(ciSha) ? ciSha : gitSha(),
  branch: process.env.WORKERS_CI_BRANCH || "unknown",
  builtAt: new Date().toISOString(),
};

writeFileSync(`${outDir}/version.json`, `${JSON.stringify(version, null, 2)}\n`);
console.log(`[gen-web-version] ${outDir}/version.json →`, version);
