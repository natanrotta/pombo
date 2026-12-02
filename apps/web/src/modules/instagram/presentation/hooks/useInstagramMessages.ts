import { useMutation } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { withOneRetry } from "@/modules/official";
import type { SendInstagramInput } from "@/modules/instagram/domain/entities/Instagram";

export interface SendInstagramArgs {
  deviceId: string;
  input: SendInstagramInput;
  /** The same one when the person tries the same content again. */
  idempotencyKey: string;
}

/** Sends a direct message. A try with no answer is repeated once, with the
 *  same key, so it can never go out twice. */
export function useSendInstagramMessage() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ deviceId, input, idempotencyKey }: SendInstagramArgs) =>
      withOneRetry(() =>
        repositories.instagram.send(deviceId, input, idempotencyKey),
      ),
    onError: (error) => handleError(error),
  });
}
