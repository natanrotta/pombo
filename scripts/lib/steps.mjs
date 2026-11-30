// Executor de etapas para `yarn make-tag` e `yarn deploy`.
//
// Cada etapa roda os seus comandos SEM jogar a saída no terminal: tudo vai para
// um arquivo de log. Na tela fica só o progresso — uma linha por etapa, com
// spinner + cronômetro enquanto roda e ✔/✖ no fim. Se uma etapa quebra, o
// pipeline para ali e mostra QUAL etapa falhou, o motivo, as últimas linhas da
// saída dela e o caminho do log completo.

import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stdout } from "node:process";
import { c, log } from "./deploy-cli.mjs";

const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const TAIL_LINES = 25;
const MAX_KEPT = 256 * 1024; // saída guardada por comando (o log tem tudo)
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** Falha de etapa com motivo legível (o que o operador lê na tela). */
export class StepFailure extends Error {}

export const fmtDuration = (ms) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Arquivo de log da execução (fora do repo, por rodada). */
export function createRunLog(name) {
  const dir = join(tmpdir(), "pingo-release");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const path = join(dir, `${name}-${stamp}.log`);
  return { path, stream: createWriteStream(path, { flags: "a", mode: 0o600 }) };
}

/**
 * Pipeline de etapas. `steps` = [{ title, run(ctx) => detalhe?, optional?, onFail? }].
 * `ctx.run(cmd, args, opts)` executa um comando com a saída indo só para o log e
 * resolve `{ code, out }`; `ctx.must(...)` faz o mesmo e lança StepFailure se o
 * exit não for 0. Uma etapa `optional` que falha vira aviso e o pipeline segue.
 * Retorna true quando todas as etapas obrigatórias passaram.
 */
export async function runSteps(steps, { logFile }) {
  const isTty = stdout.isTTY && !process.env.NO_COLOR;
  const total = steps.length;
  const width = String(total).length;
  const children = new Set();
  let interrupted = false;

  // Ctrl-C: o SIGINT chega também nos filhos (mesmo grupo de processo); não
  // saímos na hora para os `finally` das etapas limparem shadow DB/smoke.
  const onSigint = () => {
    interrupted = true;
    for (const child of children) child.kill("SIGINT");
  };
  process.on("SIGINT", onSigint);

  const write = (text) => logFile.stream.write(text);

  const run = (cmd, args, opts = {}) =>
    new Promise((resolve) => {
      write(`\n$ ${cmd} ${args.join(" ")}\n`);
      let out = "";
      const keep = (chunk) => {
        const text = chunk.toString();
        write(text);
        out = (out + text).slice(-MAX_KEPT);
      };
      const child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: opts.env ?? process.env,
        stdio: [opts.input == null ? "ignore" : "pipe", "pipe", "pipe"],
      });
      children.add(child);
      child.stdout.on("data", keep);
      child.stderr.on("data", keep);
      if (opts.input != null) child.stdin.end(opts.input);
      child.on("error", (error) => {
        keep(`${error.message}\n`);
      });
      child.on("close", (code) => {
        children.delete(child);
        write(`[exit ${code ?? "signal"}]\n`);
        resolve({ code: code ?? 1, out });
      });
    });

  let lastOut = "";
  const ctx = {
    run: async (cmd, args, opts) => {
      const res = await run(cmd, args, opts);
      lastOut = res.out;
      return res;
    },
    must: async (reason, cmd, args, opts) => {
      const res = await ctx.run(cmd, args, opts);
      if (res.code !== 0) throw new StepFailure(reason);
      return res;
    },
    log: (line) => write(`${line}\n`),
  };

  const started = Date.now();
  try {
    for (const [i, step] of steps.entries()) {
      const label = `${c.dim(`[${String(i + 1).padStart(width)}/${total}]`)} ${step.title}`;
      const at = Date.now();
      let frame = 0;
      lastOut = "";
      write(`\n===== [${i + 1}/${total}] ${step.title} =====\n`);

      const paint = () => {
        frame = (frame + 1) % SPIN.length;
        stdout.write(
          `\r\x1b[2K  ${c.cyan(SPIN[frame])} ${label} ${c.dim(fmtDuration(Date.now() - at))}`
        );
      };
      const clear = () => isTty && stdout.write("\r\x1b[2K");
      let timer = null;
      if (isTty) {
        paint();
        timer = setInterval(paint, 100);
      } else {
        log(`  … ${label}`);
      }

      let detail;
      let failure = null;
      try {
        if (interrupted) throw new StepFailure("Interrompido (Ctrl-C).");
        detail = await step.run(ctx);
        if (interrupted) failure = new StepFailure("Interrompido (Ctrl-C).");
      } catch (error) {
        failure = interrupted ? new StepFailure("Interrompido (Ctrl-C).") : error;
      } finally {
        if (timer) clearInterval(timer);
        clear();
      }
      const took = c.dim(`(${fmtDuration(Date.now() - at)})`);

      if (!failure) {
        const note = typeof detail === "string" && detail ? c.dim(` · ${detail}`) : "";
        log(`  ${c.green("✔")} ${label}${note} ${took}`);
        continue;
      }

      const reason =
        failure instanceof StepFailure
          ? failure.message
          : `Erro inesperado: ${failure?.message ?? failure}`;
      write(`FALHOU: ${reason}\n`);
      if (step.optional && !interrupted) {
        log(`  ${c.yellow("!")} ${label} ${took}`);
        log(`      ${c.yellow(reason)}`);
        continue;
      }

      log(`  ${c.red("✖")} ${label} ${took}`);
      log("");
      log(`${c.red(c.bold(`Parou na etapa ${i + 1}/${total}: ${step.title}`))}`);
      log(`${c.red("Motivo:")} ${reason}`);
      const tail = lastOut
        .replace(ANSI, "")
        .split(/\r?\n|\r/)
        .map((l) => l.trimEnd())
        .filter(Boolean)
        .slice(-TAIL_LINES);
      if (tail.length) {
        log("");
        log(c.dim(`Últimas linhas da saída da etapa:`));
        tail.forEach((l) => log(c.dim(`  │ ${l}`)));
      }
      const hint = typeof step.onFail === "function" ? step.onFail() : step.onFail;
      if (hint) {
        log("");
        log(hint);
      }
      if (i + 1 < total) {
        log("");
        log(
          c.dim(
            `Não executadas: ${steps
              .slice(i + 1)
              .map((s) => s.title)
              .join(" · ")}`
          )
        );
      }
      log("");
      log(c.dim(`Log completo: ${logFile.path}`));
      return false;
    }
    log("");
    log(c.dim(`${total} etapas em ${fmtDuration(Date.now() - started)} · log: ${logFile.path}`));
    return true;
  } finally {
    process.removeListener("SIGINT", onSigint);
    await new Promise((r) => logFile.stream.end(r));
  }
}
