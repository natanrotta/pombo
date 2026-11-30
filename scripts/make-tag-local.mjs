#!/usr/bin/env node
// `yarn make-tag` — gera a versão (vX.Y) INTEIRA na sua máquina, sem GitHub
// Actions, e PARA AÍ: não sobe nada em produção. Para subir: `yarn deploy`.
//
// Cada trava é uma etapa, nesta ordem:
//   type-check + testes da API e do conector → migrations append-only + sem
//   drift → build linux/amd64 das duas imagens → BOOT-SMOKE prod-like →
//   push no GHCR (vX.Y + latest) → git tag vX.Y.
//
// A tela mostra só o progresso (✔ por etapa). A saída dos comandos vai para um
// arquivo de log; se uma etapa quebra, o script mostra qual, o motivo e o final
// da saída dela. Antes da publicação, uma falha não deixa imagem nem tag.

import { spawnSync } from "node:child_process";
import {
  requireInteractive,
  requireGh,
  imageNames,
  prodVersion,
  latestTag,
  tagExists,
  bump,
  isValidVersion,
  question,
  choose,
  confirmChoice,
  capture,
  has,
  askClose,
  DEPLOY_REF,
  c,
  log,
  info,
  ok,
  warn,
  err,
  hr,
  fail,
} from "./lib/deploy-cli.mjs";
import { createRunLog, runSteps, sleep, StepFailure } from "./lib/steps.mjs";

// O servidor é x86_64. No Mac (arm64) o build da API roda emulado: mais lento,
// mas gera o mesmo artefato.
const PLATFORM = "linux/amd64";
const SMOKE = ["compose", "-f", "docker-compose.smoke.yml", "--profile", "connector"];
const SMOKE_DB_URL = "postgresql://postgres:smoke@postgres-smoke:5432/pingo_smoke?schema=public";
const SHADOW_NAME = "pingo-release-shadow";
const SHADOW_PORT = "55449";

function requireTools() {
  if (!has("docker")) fail("Docker não encontrado. Instale/abra o Docker Desktop e tente de novo.");
  if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) {
    fail("O Docker não está rodando. Abra o Docker Desktop e tente de novo.");
  }
  if (!has("go")) fail("Go não encontrado (os testes do conector precisam dele): brew install go");
}

// A imagem tem que ser EXATAMENTE o que está publicado na branch de produção.
function requireCleanRef() {
  spawnSync("git", ["fetch", "-q", "origin", DEPLOY_REF], { stdio: "ignore" });
  if (capture("git", ["status", "--porcelain"])) {
    fail(
      `Há alterações locais não commitadas. A release tem que ser exatamente origin/${DEPLOY_REF}: limpe o working tree.`
    );
  }
  const head = capture("git", ["rev-parse", "HEAD"]);
  const ref = capture("git", ["rev-parse", `origin/${DEPLOY_REF}`]);
  if (head !== ref) {
    fail(
      `HEAD (${head.slice(0, 9)}) ≠ origin/${DEPLOY_REF} (${ref.slice(0, 9)}). Produção sai de ${DEPLOY_REF}:\n` +
        `  git checkout ${DEPLOY_REF} && git pull`
    );
  }
  return head;
}

// Checado antes de tudo, para não descobrir isso depois de 10 minutos de build.
function requireGhcrScope() {
  const status = spawnSync("gh", ["auth", "status"], { encoding: "utf8" });
  if (!`${status.stdout}${status.stderr}`.includes("write:packages")) {
    fail(
      `Seu token do gh não tem write:packages. Rode:  ${c.bold("gh auth refresh -h github.com -s write:packages")}`
    );
  }
}

/** Etapas do build. Cada `run` devolve o detalhe exibido ao lado do ✔. */
function buildSteps({ target, sha, latest, images }) {
  const api = `${images.api}:${target}`;
  const connector = `${images.connector}:${target}`;

  const buildImage = (title, image, args) => ({
    title: `${title} ${target} (${PLATFORM})`,
    run: async (ctx) => {
      await ctx.must(`O build de ${image} falhou.`, "docker", [
        "buildx",
        "build",
        "--progress=plain",
        "--platform",
        PLATFORM,
        // Sem atestado de proveniência: o push de um manifesto simples.
        "--provenance=false",
        "--build-arg",
        `APP_VERSION=${target}`,
        "--tag",
        image,
        "--load",
        ...args,
      ]);
    },
  });

  return [
    {
      title: "Login no GHCR",
      run: async (ctx) => {
        await ctx.must(
          "docker login no ghcr.io falhou com o token do gh.",
          "docker",
          ["login", "ghcr.io", "-u", images.owner, "--password-stdin"],
          { input: capture("gh", ["auth", "token"]) }
        );
      },
    },
    {
      // O lockfile pode ter mudado no último pull.
      title: "Instalar dependências",
      run: (ctx) =>
        ctx.must("yarn install falhou.", "yarn", ["install", "--frozen-lockfile"]).then(() => {}),
    },
    {
      // O client do Prisma é gitignored: sem regenerar, o type-check roda contra
      // um client velho depois de um pull que mudou o schema.
      title: "Prisma generate",
      run: (ctx) =>
        ctx.must("prisma generate falhou.", "yarn", ["prisma:generate"]).then(() => {}),
    },
    {
      title: "Type-check",
      run: (ctx) => ctx.must("Há erros de tipo.", "yarn", ["type-check"]).then(() => {}),
    },
    {
      // Via turbo (não `yarn workspace … test`): respeita o ^build do shared-types.
      title: "Testes unitários da API",
      run: async (ctx) => {
        const { out } = await ctx.must("Testes da API falharam.", "yarn", [
          "turbo",
          "run",
          "test",
          "--filter=@pingo/api",
        ]);
        // eslint-disable-next-line no-control-regex
        const plain = out.replace(/\x1b\[[0-9;]*m/g, "");
        const passed = [...plain.matchAll(/Tests\s+(\d+) passed/g)].pop();
        return passed ? `${passed[1]} testes` : undefined;
      },
    },
    {
      // Os testes do conector que usam banco rodam no CI.
      title: "Testes do conector (Go)",
      run: async (ctx) => {
        const cwd = "apps/connector";
        await ctx.must("go vet falhou.", "go", ["vet", "./..."], { cwd });
        await ctx.must("Testes do conector falharam.", "go", ["test", "./..."], { cwd });
      },
    },
    {
      // Nenhuma migration lançada pode ser apagada, reescrita ou renomeada desde
      // a última release: só adições.
      title: "Migrations append-only",
      run: async (ctx) => {
        if (!latest) return "sem release anterior";
        const { out } = await ctx.must("git diff das migrations falhou.", "git", [
          "diff",
          "--name-status",
          latest,
          "HEAD",
          "--",
          "apps/api/prisma/migrations/",
        ]);
        const touched = out.split("\n").filter((l) => /^(D|M|R)/.test(l));
        if (touched.length) {
          throw new StepFailure(
            `Migration já lançada foi apagada/reescrita/renomeada desde ${latest}:\n  ${touched.join("\n  ")}`
          );
        }
        const added = out.split("\n").filter((l) => /^A/.test(l) && l.endsWith("migration.sql"));
        return `${added.length} nova(s) desde ${latest}`;
      },
    },
    {
      // Aplica todas as migrations num banco descartável e exige que o resultado
      // bata com o schema.prisma.
      title: "Migrations sem drift",
      run: async (ctx) => {
        await ctx.run("docker", ["rm", "-f", SHADOW_NAME]);
        await ctx.must(
          `Não consegui subir o shadow DB (porta ${SHADOW_PORT} ocupada?).`,
          "docker",
          [
            "run",
            "-d",
            "--rm",
            "--name",
            SHADOW_NAME,
            "-e",
            "POSTGRES_USER=ci",
            "-e",
            "POSTGRES_PASSWORD=ci",
            "-e",
            "POSTGRES_DB=ci_shadow",
            "-p",
            `127.0.0.1:${SHADOW_PORT}:5432`,
            "postgres:15-alpine",
          ]
        );
        try {
          // `-h 127.0.0.1` força TCP: durante o initdb a imagem sobe um servidor
          // temporário só no socket unix, que diria "pronto" cedo demais (P1001).
          let ready = false;
          for (let i = 0; i < 30 && !ready; i++) {
            const probe = ["exec", SHADOW_NAME, "pg_isready", "-h", "127.0.0.1", "-U", "ci"];
            ready = (await ctx.run("docker", probe)).code === 0;
            if (!ready) await sleep(1000);
          }
          if (!ready) throw new StepFailure("O shadow DB não ficou pronto em 30s.");
          // O Prisma recusa um shadow igual ao DATABASE_URL (P3025). Só o
          // ci_shadow é escrito; o `postgres` do mesmo container fica intocado.
          const base = `postgresql://ci:ci@127.0.0.1:${SHADOW_PORT}`;
          const { code, out } = await ctx.run(
            "node_modules/.bin/prisma",
            [
              "migrate",
              "diff",
              "--from-migrations",
              "prisma/migrations",
              "--to-schema",
              "prisma/schema.prisma",
              "--exit-code",
            ],
            {
              cwd: "apps/api",
              env: {
                ...process.env,
                DATABASE_URL: `${base}/postgres?schema=public`,
                SHADOW_DATABASE_URL: `${base}/ci_shadow?schema=public`,
              },
            }
          );
          if (code === 2) {
            throw new StepFailure(
              "DRIFT: o schema.prisma difere das migrations. Gere a migration que falta (yarn prisma:migrate --name <nome>)."
            );
          }
          if (code !== 0) {
            throw new StepFailure(
              /P1001/.test(out)
                ? "O shadow DB não respondeu (P1001): falha local, não de migration. Rode de novo."
                : `prisma migrate diff falhou (exit ${code}): provável migration que não aplica.`
            );
          }
        } finally {
          await ctx.run("docker", ["rm", "-f", SHADOW_NAME]);
        }
      },
    },
    // Só a tag vX.Y aqui. A :latest local é retagueada na publicação: o smoke
    // baixa a :latest da release anterior e sobrescreveria uma recém-buildada.
    buildImage("Build da API", api, [
      "--file",
      "apps/api/Dockerfile",
      "--target",
      "runtime",
      "--build-arg",
      `GIT_COMMIT=${sha}`,
      ".",
    ]),
    buildImage("Build do conector", connector, ["apps/connector"]),
    {
      // Schema da release anterior → sobe a nova por cima → a API tem que
      // devolver a versão e o conector tem que ficar saudável no mesmo banco.
      title: "Boot smoke prod-like",
      run: async (ctx) => {
        const prev = `${images.api}:latest`;
        const env = { ...process.env, API_IMAGE: api, CONNECTOR_IMAGE: connector };
        const compose = (...args) => ctx.run("docker", [...SMOKE, ...args], { env });
        // Um stack que sobrou de um Ctrl-C já teria as migrations aplicadas.
        await compose("down", "-v");
        try {
          const wait = ["up", "-d", "--wait", "--wait-timeout"];
          if ((await compose(...wait, "60", "postgres-smoke", "redis-smoke")).code !== 0) {
            throw new StepFailure("O Postgres/Redis de smoke não subiu.");
          }

          let base = "banco vazio";
          if (latest) {
            await ctx.must(`Não consegui baixar ${prev}, a release anterior.`, "docker", [
              "pull",
              "--platform",
              PLATFORM,
              prev,
            ]);
            await ctx.must(
              "As migrations da release ANTERIOR falharam: não dá para validar a nova sobre elas.",
              "docker",
              [
                "run",
                "--rm",
                "--platform",
                PLATFORM,
                "--network",
                "pingo-smoke_default",
                "-e",
                `DATABASE_URL=${SMOKE_DB_URL}`,
                "--entrypoint",
                "node_modules/.bin/prisma",
                prev,
                "migrate",
                "deploy",
              ]
            );
            base = "schema da release anterior";
          }

          for (const service of ["api", "connector"]) {
            if ((await compose(...wait, "300", service)).code !== 0) {
              await compose("logs", "--no-color", "--tail=150", service);
              throw new StepFailure(`A imagem de ${service} ${target} NÃO sobe.`);
            }
          }
          const { out } = await compose(
            "exec",
            "-T",
            "api",
            "wget",
            "-qO-",
            "http://127.0.0.1:3333/api/health"
          );
          const running = out.match(/"version":"([^"]*)"/)?.[1];
          if (running !== target) {
            throw new StepFailure(
              `/api/health devolveu '${running ?? ""}' (esperava '${target}'): o APP_VERSION não carimbou.`
            );
          }
          return `${base} + API e conector no ar, /api/health=${target}`;
        } finally {
          await compose("down", "-v");
        }
      },
    },
    {
      // O conector antes: uma versão só aparece no `yarn deploy` (git tag) com as
      // duas imagens publicadas.
      title: "Publicar as imagens no GHCR",
      run: async (ctx) => {
        // O build usa o working tree vivo: se ele mudou no meio, a imagem não é
        // mais a branch de produção.
        if (
          capture("git", ["rev-parse", "HEAD"]) !== sha ||
          capture("git", ["status", "--porcelain"])
        ) {
          throw new StepFailure(
            `O working tree mudou durante o build (HEAD ≠ ${sha.slice(0, 9)} ou há alterações): nada foi publicado.`
          );
        }
        for (const image of [images.connector, images.api]) {
          await ctx.must("docker tag :latest falhou.", "docker", [
            "tag",
            `${image}:${target}`,
            `${image}:latest`,
          ]);
        }
        for (const tag of [target, "latest"]) {
          for (const image of [images.connector, images.api]) {
            await ctx.must(`docker push ${image}:${tag} falhou.`, "docker", [
              "push",
              `${image}:${tag}`,
            ]);
          }
        }
        return `API + conector · ${target} + latest`;
      },
    },
    {
      title: `Criar git tag ${target}`,
      run: async (ctx) => {
        await ctx.must(`git tag ${target} falhou.`, "git", ["tag", target, sha]);
        await ctx.must(`git push do tag ${target} falhou.`, "git", [
          "push",
          "origin",
          `refs/tags/${target}`,
        ]);
        return sha.slice(0, 9);
      },
      onFail: () =>
        c.yellow(
          `As imagens já estão no GHCR. Para terminar à mão:  git tag -f ${target} ${sha} && git push origin refs/tags/${target}`
        ),
    },
  ];
}

async function main() {
  requireInteractive();
  const repo = requireGh();
  const images = imageNames(repo);
  requireTools();
  requireGhcrScope();

  log(c.bold("\n📦 Gerar tag de versão — build local (sem GitHub Actions)\n"));
  const sha = requireCleanRef();
  const running = await prodVersion();
  const latest = latestTag();
  info(`Repo ${repo} · commit ${c.cyan(sha.slice(0, 9))} (origin/${DEPLOY_REF})`);
  info(
    `Em produção: ${running ? c.cyan(running) : c.dim("desconhecida")} · último tag: ${latest ? c.cyan(latest) : c.dim("nenhum")}`
  );
  hr();

  const choices = [
    { value: "minor", label: `Minor  → ${bump(latest, "minor")}`, hint: "(padrão)" },
    { value: "major", label: `Major  → ${bump(latest, "major")}` },
    { value: "custom", label: "Versão específica (digitar o vX.Y)" },
  ];
  const kind = await choose(
    "Que tipo de versão você quer gerar?",
    // Sem tag anterior, minor e major dariam o mesmo v1.0.
    latest ? choices : choices.filter((ch) => ch.value !== "major")
  );
  const target = (
    kind === "custom" ? await question("Digite a versão (vX.Y)", "") : bump(latest, kind)
  ).trim();
  if (!isValidVersion(target))
    fail(`Versão inválida: "${target}". Use o formato vX.Y (ex.: v1.5).`);
  if (tagExists(target))
    fail(`O tag ${target} já existe. Escolha outra versão (ou faça deploy dele).`);

  if (
    !(await confirmChoice(`Gerar a versão ${target}? (não sobe em produção)`, `Gerar ${target}`))
  ) {
    warn("Cancelado — nada foi gerado.");
    askClose();
    process.exit(1);
  }
  askClose();

  hr();
  const logFile = createRunLog(`make-tag-${target}`);
  const passed = await runSteps(buildSteps({ target, sha, latest, images }), { logFile });
  hr();
  if (!passed) {
    err(`${target} NÃO foi gerada.`);
    process.exit(1);
  }
  ok(`Tag ${c.bold(target)} gerada e publicada no GHCR. Produção não foi tocada.`);
  info(`Para subir:  ${c.bold("yarn deploy")}  (e escolha ${target}).`);
  process.exit(0);
}

main().catch((error) => {
  askClose();
  err(`Erro inesperado: ${error?.message ?? error}`);
  process.exit(1);
});
