import type { MessageStatus } from "@pingo/shared-types";
import type { message_status } from "@generated/prisma/enums";
import { InternalError } from "@shared/error";

/**
 * The status of a stored send. The database enum still has `HELD`, from the
 * approvals that no longer exist: nothing writes it, and the migration that
 * removed them settled every row that had it, so finding one is a bug.
 */
export function toMessageStatus(status: message_status): MessageStatus {
  if (status === "HELD") throw new InternalError("A send is still HELD");
  return status;
}
