import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import { BadRequestError, NotFoundError } from "@shared/error";

/** Gives up on a dead letter. The row it points to stays failed. */
@injectable()
export class DiscardDeadLetterUseCase {
  constructor(
    @inject(DI_TOKENS.DeadLettersRepository)
    private readonly deadLetters: IDeadLettersRepository,
  ) {}

  async execute(id: string, note: string): Promise<void> {
    const reason = note.trim();
    if (reason === "") throw new BadRequestError("Say why it is discarded");
    const [letter] = await this.deadLetters.list({ id }, 1);
    if (!letter) throw new NotFoundError("Dead letter not found");
    await this.deadLetters.discard(letter, reason, new Date());
  }
}
