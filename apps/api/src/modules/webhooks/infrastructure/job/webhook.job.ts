import { container } from "tsyringe";
import {
  DeliverWebhooksUseCase,
  RelayEventsUseCase,
} from "@modules/webhooks/application/use-case/webhooks";

/** Fans out the new events, then sends everything that is due. */
export async function runWebhooks(): Promise<void> {
  await container.resolve(RelayEventsUseCase).execute();
  const deliver = container.resolve(DeliverWebhooksUseCase);
  while ((await deliver.execute()) > 0);
}
