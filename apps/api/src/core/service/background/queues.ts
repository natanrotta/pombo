import { container } from "tsyringe";
import { env } from "@core/config";
import { DI_TOKENS } from "@core/container/tokens";
import {
  listenToDeviceEvents,
  registerWebhookQueues,
} from "@modules/webhooks/infrastructure/job/webhook.job";
import { registerMediaQueues } from "@modules/conversations/infrastructure/job/media.job";
import { registerReadReceiptQueue } from "@modules/conversations/infrastructure/job/read-receipt.job";
import { registerDeviceProfileQueue } from "@modules/devices/infrastructure/job/device-profile.job";
import { registerHistorySyncQueue } from "@modules/devices/infrastructure/job/history-sync.job";
import { registerInstagramQueues } from "@modules/instagram/infrastructure/job/instagram.job";
import { registerOfficialQueues } from "@modules/whatsapp-official/infrastructure/job/official.job";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";
import { registerMaintenanceQueue } from "./maintenance";

/** Every process registers every queue, because the ones that only answer
 *  requests watch them too. Only the others process them. */
export function startQueues(role: (typeof env)["PROCESS_ROLE"]): void {
  const queues = container.resolve<IQueueProvider>(DI_TOKENS.QueueProvider);
  registerWebhookQueues(queues);
  registerMaintenanceQueue(queues);
  registerMediaQueues(queues);
  registerReadReceiptQueue(queues);
  registerDeviceProfileQueue(queues);
  if (env.WHATSAPP_ENABLED) registerHistorySyncQueue(queues);
  if (env.WHATSAPP_OFFICIAL_ENABLED) registerOfficialQueues(queues);
  if (env.INSTAGRAM_ENABLED) registerInstagramQueues(queues);
  if (role === "web") return;
  queues.startWorkers();
  listenToDeviceEvents(queues);
}
