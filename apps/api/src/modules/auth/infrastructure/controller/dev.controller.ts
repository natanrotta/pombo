import { randomUUID } from "crypto";
import { Request, Response } from "express";
import { container } from "tsyringe";
import type {
  ApiSuccessResponse,
  DevImpersonateResponseDTO,
  DevUserListItemDTO,
} from "@pingo/shared-types";
import {
  DevImpersonateUseCase,
  ListDevUsersUseCase,
} from "@modules/auth/application/use-case/dev";
import {
  setAccessTokenCookie,
  setAuthCookies,
} from "@core/http/helpers/auth-cookies";
import { logger } from "@core/http/logger";

export class DevController {
  async listUsers(_req: Request, res: Response): Promise<Response> {
    const users = await container.resolve(ListDevUsersUseCase).execute();

    return res.status(200).json({
      ok: true,
      data: users,
    } satisfies ApiSuccessResponse<DevUserListItemDTO[]>);
  }

  async impersonate(req: Request, res: Response): Promise<Response> {
    const result = await container
      .resolve(DevImpersonateUseCase)
      .execute(req.body.userId);

    const csrfToken = randomUUID();
    setAuthCookies(res, result.refreshToken, csrfToken);
    setAccessTokenCookie(res, result.token);

    logger.warn({ userId: result.user.id }, "[DEV] Quick login");

    return res.status(200).json({
      ok: true,
      data: { user: result.user, token: result.token, csrfToken },
    } satisfies ApiSuccessResponse<DevImpersonateResponseDTO>);
  }
}
