import { container } from "tsyringe";
import { AnnounceWaitingChatsUseCase } from "@modules/replies/application/use-case/replies";

/** Calls the agents that have enough chats to answer. */
export async function runReplies(): Promise<void> {
  await container.resolve(AnnounceWaitingChatsUseCase).execute();
}
