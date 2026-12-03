import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/modules/auth";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { useNotify } from "@/shared/hooks/useNotify";
import { photoFileProblem } from "@/modules/settings/presentation/utils/photoFile";

/** Saves the name on the profile; the session's user follows. */
export function useSaveName() {
  const { t } = useTranslation("settings");
  const { updateProfile } = useAuth();
  const { showSuccess } = useNotify();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (name: string) => updateProfile({ name }),
    onSuccess: () => showSuccess(t("profile.nameSaved")),
    onError: (error) => handleError(error, t("profile.nameError")),
  });
}

/** Uploads a new photo. A file the API would refuse is refused here, with
 *  the reason, and never sent. */
export function useUploadPhoto() {
  const { t } = useTranslation("settings");
  const { uploadAvatar } = useAuth();
  const { showSuccess } = useNotify();
  const { handleError } = useErrorHandler();
  const mutation = useMutation({
    mutationFn: (file: File) => uploadAvatar(file),
    onSuccess: () => showSuccess(t("profile.photo.updated")),
    onError: (error) => handleError(error, t("profile.photo.updateError")),
  });

  const upload = (file: File, options?: { onSettled?: () => void }) => {
    const problem = photoFileProblem(file);
    if (problem) {
      handleError(undefined, t(problem));
      options?.onSettled?.();
      return;
    }
    mutation.mutate(file, options);
  };

  return { upload, isPending: mutation.isPending };
}

/** Removes the photo; the initials take its place. */
export function useRemovePhoto() {
  const { t } = useTranslation("settings");
  const { removeAvatar } = useAuth();
  const { showSuccess } = useNotify();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: () => removeAvatar(),
    onSuccess: () => showSuccess(t("profile.photo.removed")),
    onError: (error) => handleError(error, t("profile.photo.removeError")),
  });
}
