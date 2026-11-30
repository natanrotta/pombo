/* eslint-disable no-console -- CLI script: console output is the intended UX */
/**
 * The dead letters, for who operates this Pingo (`make dlq …`):
 *
 *   list    [--queue=…] [--kind=…]
 *   redrive --id=… | --queue=… [--kind=…] | --all
 *   discard --id=… --note="why"
 *
 * It only writes to the database. The workers do the rest.
 */
import "reflect-metadata";
import "@core/container";
import { parseArgs } from "node:util";
import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { prisma } from "@core/database/prisma/prisma-client";
import { DiscardDeadLetterUseCase } from "@modules/queues/application/use-case/dead-letters";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import { BadRequestError } from "@shared/error";

const LIST_LIMIT = 100;

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      id: { type: "string" },
      queue: { type: "string" },
      kind: { type: "string" },
      note: { type: "string" },
      all: { type: "boolean" },
    },
  });
  const { id, queue, kind, note = "", all } = values;
  const filter = { id, queue, errorKind: kind };
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );

  switch (positionals[0]) {
    case "list": {
      const letters = await deadLetters.list(filter, LIST_LIMIT);
      console.table(
        letters
          .map((letter) => letter.toJSON())
          .map((letter) => ({
            id: letter.id,
            queue: letter.queue,
            key: letter.key,
            status: letter.status,
            kind: letter.errorKind,
            error: letter.errorMessage.slice(0, 60),
            redriven: letter.redriveCount,
            failed: letter.lastFailedAt.toISOString(),
          })),
      );
      return;
    }
    case "redrive":
      if (!id && !queue && !all) {
        throw new BadRequestError("Use --id, --queue or --all");
      }
      console.log(
        `${await deadLetters.requestRedrive(filter)} will be processed again`,
      );
      return;
    case "discard":
      await container.resolve(DiscardDeadLetterUseCase).execute(id ?? "", note);
      console.log("discarded");
      return;
    default:
      throw new BadRequestError("Use list, redrive or discard");
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect())
  // The container may have opened connections that would keep it alive.
  .finally(() => process.exit());
