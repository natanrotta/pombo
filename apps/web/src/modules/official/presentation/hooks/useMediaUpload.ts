import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { repositories } from "@/core/di/repositories";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type {
  OfficialMedia,
  OfficialMediaType,
} from "@/modules/official/domain/entities/OfficialMessage";
import {
  checkFile,
  maxMegabytes,
} from "@/modules/official/presentation/utils/officialFile";

interface UploadArgs {
  deviceId: string;
  file: File;
  mimeType: string;
  signal: AbortSignal;
  onProgress: (progress: number) => void;
}

function useUploadFile() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ deviceId, file, mimeType, ...options }: UploadArgs) =>
      repositories.official.uploadMedia(deviceId, file, mimeType, options),
    // It would keep the file in memory.
    gcTime: 0,
    onError: (error, { signal }) => {
      // Who cancelled it knows.
      if (!signal.aborted) handleError(error);
    },
  });
}

export interface MediaUpload {
  /** What was chosen, from the start of the upload. */
  file: { name: string; size: number; type: OfficialMediaType } | null;
  /** From 0 to 1; `null` when nothing is being uploaded. */
  progress: number | null;
  /** Ready to be sent. */
  media: OfficialMedia | null;
  /** Why the file was not accepted here, or that its upload failed. */
  error: string | null;
  choose: (file: File) => void;
  /** Cancels the upload, or takes the file away. */
  clear: () => void;
}

/**
 * One file for one message. It goes to Meta as soon as it is chosen, so that
 * the send itself is quick and can be tried again without another upload.
 *
 * @param onChange called with each file that is ready, and with `null` when it
 *   is not there any more. Must be stable.
 */
export function useMediaUpload(
  deviceId: string,
  allowed: readonly OfficialMediaType[],
  onChange?: (media: OfficialMedia | null) => void,
): MediaUpload {
  const { t } = useTranslation("official");
  const { mutate, reset } = useUploadFile();
  const [file, setFile] = useState<MediaUpload["file"]>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [media, setMedia] = useState<OfficialMedia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  // Nobody would use a file that arrives after this.
  useEffect(() => () => controllerRef.current?.abort(), []);

  const clear = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    reset();
    setFile(null);
    setProgress(null);
    setMedia(null);
    setError(null);
    onChange?.(null);
  }, [reset, onChange]);

  const choose = useCallback(
    (chosen: File) => {
      clear();
      const checked = checkFile(chosen, allowed);
      if (checked.problem) {
        setError(
          t(`file.errors.${checked.problem}`, {
            max: checked.problem === "size" ? maxMegabytes(checked.type) : 0,
          }),
        );
        return;
      }

      const controller = new AbortController();
      controllerRef.current = controller;
      setFile({ name: chosen.name, size: chosen.size, type: checked.type });
      setProgress(0);
      mutate(
        {
          deviceId,
          file: chosen,
          mimeType: checked.mimeType,
          signal: controller.signal,
          onProgress: (value) => {
            if (!controller.signal.aborted) setProgress(value);
          },
        },
        {
          onSuccess: (uploaded) => {
            if (controller.signal.aborted) return;
            setProgress(null);
            setMedia(uploaded);
            onChange?.(uploaded);
            reset();
          },
          onError: () => {
            if (controller.signal.aborted) return;
            setFile(null);
            setProgress(null);
            // The toast says why.
            setError(t("file.errors.failed"));
            reset();
          },
        },
      );
    },
    [clear, allowed, mutate, reset, deviceId, onChange, t],
  );

  return { file, progress, media, error, choose, clear };
}
