import type { DevImpersonateResponseDTO, DevUserListItemDTO } from "@pingo/shared-types";
import { httpClient } from "@/core/http/httpClient";

export class HttpDevAuthRepository {
  async listUsers(): Promise<DevUserListItemDTO[]> {
    // With the flag off in the API the route does not exist and the call answers
    // 401: show the panel's error instead of treating it as an expired session.
    return httpClient.get<never, DevUserListItemDTO[]>("/dev/users", {
      skipSessionExpiredRedirect: true,
    });
  }

  /** The API sets the session cookies, exactly like a real sign-in. */
  async impersonate(userId: string): Promise<void> {
    await httpClient.post<never, DevImpersonateResponseDTO>(
      "/dev/impersonate",
      { userId },
      { skipSessionExpiredRedirect: true },
    );
  }
}
