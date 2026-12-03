import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/modules/auth";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { useNotify } from "@/shared/hooks/useNotify";

/** E-mails the signed-in user a link to create a new password, through the
 *  same request (and rate limit) as "Esqueci minha senha". */
export function usePasswordLink() {
  const { t } = useTranslation("settings");
  const { requestPasswordReset } = useAuth();
  const { showSuccess } = useNotify();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (email: string) => requestPasswordReset({ email }),
    onSuccess: (_data, email) => showSuccess(t("security.linkSent", { email })),
    onError: (error) => handleError(error, t("security.linkError")),
  });
}
