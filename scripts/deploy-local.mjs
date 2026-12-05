#!/usr/bin/env node
// `yarn deploy` (e `yarn rollback`) — sobe uma versão JÁ GERADA (`yarn make-tag`)
// em produção, SEM GitHub Actions.
//
// Mostra a versão que está no ar, deixa SELECIONAR a tag (versão mais antiga que
// a de produção = rollback), pergunta se o conector do WhatsApp também troca e
// faz o cutover por SSH da sua máquina, uma etapa por vez: pré-flight → compose
// da versão → pull → migrate → API → conector (só se pedido) →
// registra a versão → confere o /api/health no servidor e de fora.
//
// O deploy nunca derruba as conexões do WhatsApp por conta própria: o conector
// só é trocado quando pedido, ou quando ainda não existe no servidor.
//
// A tela mostra só o progresso (✔ por etapa). A saída remota vai para um
// arquivo de log; se uma etapa quebra, o script mostra qual, o motivo, o final
// da saída dela e se a produção foi ou não tocada.

import { execFileSync, spawnSync } from "node:child_process";
import {
  requireInteractive,
  requireGh,
  requireDeployTarget,
  imageNames,
  prodVersion,
  fetchTags,
  recentTags,
  tagExists,
  isValidVersion,
  question,
  choose,
  confirmChoice,
  askConnector,
  capture,
  askClose,
  TAG_PICK_LIMIT,
  HEALTH_URL,
  APP_HOST,
  SSH_USER,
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

const APP_DIR = process.env.APP_DIR || "/opt/pingo/app/infra/app";
const COMPOSE = "docker compose -f docker-compose.prod.yml";
const COMPOSE_PATH = "infra/app/docker-compose.prod.yml";
// BatchMode: sem senha interativa escondida atrás do spinner, falha na hora.
const SSH = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", `${SSH_USER}@${APP_HOST}`];

/** O compose como está NO TAG: o servidor recebe o compose da versão que sobe. */
function composeAt(tag) {
  try {
    return execFileSync("git", ["show", `${tag}:${COMPOSE_PATH}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return null;
  }
}

/** Há um conector no servidor? Falha aqui = sem SSH, e nada foi tocado. */
function connectorIsRunning() {
  const res = spawnSync("ssh", [...SSH, "docker ps --format '{{.Names}}'"], { encoding: "utf8" });
  if (res.status !== 0) {
    fail(`Não consegui falar com o Docker em ${SSH_USER}@${APP_HOST}:\n  ${res.stderr.trim()}`);
  }
  return res.stdout.split("\n").includes("pingo-connector");
}

const versionKey = (v) => v.slice(1).split(".").map(Number);
const isOlder = (a, b) => {
  const [aMaj, aMin] = versionKey(a);
  const [bMaj, bMin] = versionKey(b);
  return aMaj < bMaj || (aMaj === bMaj && aMin < bMin);
};

const UNTOUCHED = c.green("Produção INTOCADA: os containers antigos seguem no ar.");
const COMPOSE_SWAPPED = c.green(
  "Containers INTOCADOS. Só o docker-compose.prod.yml do servidor já é o desta versão (o anterior está em .prev); o próximo deploy o substitui."
);

function deploySteps({ tag, running, images, withConnector }) {
  const remote = (ctx, reason, script, opts) =>
    ctx.must(
      reason,
      "ssh",
      [
        ...SSH,
        `set -e; cd ${APP_DIR}; export API_IMAGE=${images.api}:${tag}` +
          `${withConnector ? ` CONNECTOR_IMAGE=${images.connector}:${tag}` : ""}; ${script}`,
      ],
      opts
    );
  const compose = composeAt(tag);
  const backHint = () =>
    running && running !== tag
      ? c.yellow(
          `Produção pode estar afetada. Para voltar:  ${c.bold("yarn rollback")}  e escolha ${running}.`
        )
      : c.yellow("Produção pode estar afetada. Veja os logs:  make logs");

  /** Sobe UM serviço e espera ficar saudável. --no-deps: nunca recria os outros. */
  const up = (title, service, timeout, onFail) => ({
    title,
    run: async (ctx) => {
      try {
        await remote(
          ctx,
          `O container de ${service} não ficou saudável em ${timeout}s.`,
          `${COMPOSE} up -d --no-deps --wait --wait-timeout ${timeout} ${service}`
        );
      } catch (error) {
        // Os logs do container viram o final da saída da etapa (exibido na tela).
        await ctx.run("ssh", [...SSH, `docker logs --tail=40 pingo-${service} 2>&1`]);
        throw error;
      }
    },
    onFail,
  });

  return [
    {
      title: "Conectar no servidor e conferir o ambiente",
      run: async (ctx) => {
        await remote(
          ctx,
          `SSH em ${SSH_USER}@${APP_HOST} falhou, ou o servidor não está pronto (rode make host-setup).`,
          `for f in ../.env.prod ../.env.connector; do ` +
            `grep -qE "^[A-Z_][A-Z0-9_]*=." $f || { echo "$f ausente ou vazio"; exit 1; }; done; ` +
            `for s in db redis; do ` +
            `[ "$(docker inspect -f "{{.State.Health.Status}}" pingo-$s)" = healthy ] ` +
            `|| { echo "pingo-$s não está saudável"; exit 1; }; done`
        );
        return APP_HOST;
      },
      onFail: UNTOUCHED,
    },
    {
      // O compose vem do próprio tag: um rollback leva junto o compose da versão
      // antiga. Trocar o arquivo não mexe em container; o anterior fica em .prev.
      title: "Enviar o compose da versão para o servidor",
      run: async (ctx) => {
        if (!compose) throw new StepFailure(`${COMPOSE_PATH} não existe no tag ${tag}.`);
        await remote(
          ctx,
          "Não consegui gravar ou validar o docker-compose.prod.yml no servidor.",
          `cat > docker-compose.prod.yml.next; ` +
            `docker compose -f docker-compose.prod.yml.next config --services >/dev/null; ` +
            `if [ -f docker-compose.prod.yml ]; then cp docker-compose.prod.yml docker-compose.prod.yml.prev; fi; ` +
            `mv docker-compose.prod.yml.next docker-compose.prod.yml`,
          { input: compose }
        );
      },
      onFail: UNTOUCHED,
    },
    {
      // As imagens são privadas. O token vai por stdin para uma configuração
      // temporária do Docker, apagada no fim: nenhuma credencial fica no servidor.
      title: `Baixar as imagens ${tag}`,
      run: async (ctx) => {
        await remote(
          ctx,
          `Não consegui baixar as imagens ${tag} no servidor.`,
          `export DOCKER_CONFIG=$(mktemp -d); trap 'rm -rf "$DOCKER_CONFIG"' EXIT; ` +
            `docker login ghcr.io -u ${images.owner} --password-stdin >/dev/null; ` +
            `${COMPOSE} pull --quiet api${withConnector ? " connector" : ""}`,
          { input: process.env.GHCR_TOKEN || capture("gh", ["auth", "token"]) }
        );
        return withConnector ? "API + conector" : "só a API";
      },
      onFail: COMPOSE_SWAPPED,
    },
    {
      title: "Aplicar migrations (prisma migrate deploy)",
      run: async (ctx) => {
        const { out } = await remote(
          ctx,
          "A migration falhou.",
          `${COMPOSE} run --rm --no-deps -T --entrypoint node_modules/.bin/prisma api migrate deploy`
        );
        const applied = [...out.matchAll(/Applying migration `([^`]+)`/g)].map((m) => m[1]);
        return applied.length
          ? `${applied.length} aplicada(s): ${applied.join(", ")}`
          : "nenhuma pendente";
      },
      onFail: c.yellow(
        "Os containers antigos seguem no ar, mas o banco pode ter recebido parte das migrations. Confira:  make db-status"
      ),
    },
    up(`Subir a API ${tag} e aguardar healthy`, "api", 300, backHint),
    {
      // A API roda todos os loops de fundo; o worker das versões com filas sai.
      title: "Remover o worker antigo, se ainda existir",
      optional: true,
      run: async (ctx) => {
        await remote(
          ctx,
          "Não consegui remover o container pingo-worker.",
          `docker rm -f pingo-worker >/dev/null 2>&1 || true`
        );
      },
    },
    ...(withConnector
      ? [
          // O Compose para o antigo antes de criar o novo, como o lock do banco exige.
          up(`Trocar o conector do WhatsApp por ${tag}`, "connector", 180, () =>
            c.yellow(
              "A API está no ar, mas os números podem estar desconectados. Veja:  make logs-connector"
            )
          ),
        ]
      : []),
    {
      // Não-fatal: os containers novos já estão no ar. O .env também guarda o
      // API_DOMAIN do Caddy, então só as linhas das imagens são trocadas.
      title: "Registrar a versão no servidor e limpar imagens antigas",
      optional: true,
      run: async (ctx) => {
        await remote(
          ctx,
          "Não consegui gravar as imagens no .env do servidor (os containers novos estão no ar).",
          `touch .env; { grep -vE "^(API_IMAGE|CONNECTOR_IMAGE)=" .env || true; ` +
            `echo "API_IMAGE=$API_IMAGE"; ` +
            `echo "CONNECTOR_IMAGE=$(docker inspect -f "{{.Config.Image}}" pingo-connector)"; } > .env.next; ` +
            `mv .env.next .env; chmod 644 .env; docker image prune -af --filter "until=168h" >/dev/null`
        );
      },
    },
    {
      // Um container saudável não basta: com o CONNECTOR_TOKEN diferente, a API
      // não consegue usar o conector.
      title: "Verificar /api/health no servidor",
      run: async (ctx) => {
        let last = "";
        for (let i = 0; i < 10; i++) {
          const { code, out } = await ctx.run("ssh", [
            ...SSH,
            "curl -fsS --max-time 8 http://127.0.0.1:3333/api/health",
          ]);
          last = out.trim();
          const version = last.match(/"version":"([^"]*)"/)?.[1];
          const connector = last.match(/"connector":"([^"]*)"/)?.[1];
          if (code === 0 && version === tag && (connector === "up" || !last.includes('"gateway"'))) {
            return connector ? `${tag} · conector ${connector}` : `${tag} · WhatsApp desligado`;
          }
          await sleep(3000);
        }
        throw new StepFailure(
          `A API não confirmou ${tag} com o conector acessível em ~30s. ` +
            `"unauthorized" = CONNECTOR_TOKEN diferente no .env.prod e no .env.connector. Última resposta: ${last || "nenhuma"}`
        );
      },
      onFail: backHint,
    },
    {
      title: "Verificar /api/health de fora",
      run: async (ctx) => {
        let last = "";
        for (let i = 0; i < 10; i++) {
          try {
            const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(8000) });
            last = await res.text();
            ctx.log(`GET ${HEALTH_URL} → ${res.status} ${last}`);
            if (res.ok && JSON.parse(last)?.version === tag) return `${HEALTH_URL} → ${tag}`;
          } catch (error) {
            last = error?.cause?.code ?? error?.message ?? String(error);
            ctx.log(`GET ${HEALTH_URL} → ${last}`);
          }
          await sleep(3000);
        }
        throw new StepFailure(
          `/api/health não confirmou ${tag} em ~30s (última resposta: ${last.slice(0, 200) || "nenhuma"}).`
        );
      },
      onFail: c.yellow(
        `A ${tag} ESTÁ NO AR no servidor (etapa anterior). O problema é o caminho público: DNS, Cloudflare, certificado ou Caddy (make logs-caddy).`
      ),
    },
  ];
}

async function main() {
  requireInteractive();
  requireDeployTarget();
  if (!APP_HOST) fail("APP_HOST vazio. Preencha infra/deploy.env (modelo: infra/deploy.env.example).");
  const images = imageNames(requireGh());

  log(c.bold("\n🚀 Deploy em produção — direto, sem GitHub Actions\n"));

  fetchTags();
  const running = await prodVersion();
  info(`Versão em produção agora: ${running ? c.cyan(running) : c.dim("desconhecida")}`);
  if (!running) {
    warn(
      "Produção NÃO está respondendo /api/health: é o primeiro deploy, ou ela já está fora do ar."
    );
  }

  const tags = recentTags();
  if (!tags.length) fail("Nenhuma versão publicada (tag vX.Y). Gere uma com `yarn make-tag`.");
  const pick = tags.slice(0, TAG_PICK_LIMIT);
  const rest = tags.slice(TAG_PICK_LIMIT);
  hr();

  const choices = pick.map((t, i) => {
    const notes = [];
    if (i === 0) notes.push("última versão");
    if (t === running) notes.push("já está no ar");
    else if (running && isValidVersion(running) && isOlder(t, running)) notes.push("rollback");
    return {
      value: t,
      label: notes.length ? `${t} — ${notes.join(" · ")}` : t,
      hint: i === 0 ? "(padrão)" : undefined,
    };
  });
  choices.push({ value: "specific", label: "Outra versão (vX.Y) — digitar manualmente" });

  let tag = await choose("Qual versão subir?", choices);
  if (tag === "specific") {
    if (rest.length) info(`Outras versões publicadas: ${rest.map((t) => c.cyan(t)).join(", ")}`);
    tag = (await question("Digite a versão (vX.Y)", pick[0])).trim();
  }
  if (!isValidVersion(tag)) fail(`Versão inválida: "${tag}". Use o formato vX.Y (ex.: v1.4).`);
  if (!tagExists(tag)) fail(`O tag ${tag} não existe: gere a versão antes com \`yarn make-tag\`.`);
  if (tag === running) warn(`${tag} já está no ar.`);

  let withConnector = true;
  if (connectorIsRunning()) withConnector = await askConnector();
  else info("O conector do WhatsApp ainda não está no servidor: ele sobe junto.");

  hr();
  const rollback = running && isValidVersion(running) && isOlder(tag, running);
  log(
    `${c.bold(running ?? "?")} → ${c.bold(c.green(tag))}` +
      (rollback ? c.yellow("  (ROLLBACK — as migrations NÃO são revertidas)") : "")
  );
  log(c.dim(`  Conector do WhatsApp: ${withConnector ? `sobe na ${tag}` : "mantido"}.`));
  log(c.dim('  Os containers só são trocados a partir de "Subir a API".'));
  log("");
  if (!(await confirmChoice(`Subir ${tag} em PRODUÇÃO?`, `Subir ${tag}`))) {
    warn("Cancelado — produção não foi tocada.");
    askClose();
    process.exit(1);
  }
  askClose();

  hr();
  const logFile = createRunLog(`deploy-${tag}`);
  const passed = await runSteps(deploySteps({ tag, running, images, withConnector }), { logFile });
  hr();
  if (passed) ok(`${c.bold(tag)} no ar.`);
  else err(`O deploy de ${tag} não foi concluído.`);
  process.exit(passed ? 0 : 1);
}

main().catch((error) => {
  askClose();
  err(`Erro inesperado: ${error?.message ?? error}`);
  process.exit(1);
});
