import { container } from "tsyringe";
import { AutoSyncTemplatesUseCase } from "@modules/whatsapp-official/application/use-case/templates";

/** How often it looks for WABAs whose templates are old. A run starts a batch,
 *  so the imports of many WABAs spread over the hours instead of all at once. */
export const TEMPLATE_AUTO_SYNC_INTERVAL_MS = 10 * 60 * 1000;

/** Imports again the templates that were not imported for a while. */
export async function runTemplateAutoSync(): Promise<void> {
  await container.resolve(AutoSyncTemplatesUseCase).execute();
}
