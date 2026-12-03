import { Request, Response } from "express";
import { container } from "tsyringe";
import {
  CreateApiTokenUseCase,
  ListApiTokensUseCase,
  RevokeApiTokenUseCase,
} from "@modules/account/application/use-case/api-token";
import { GetApiUsageUseCase } from "@modules/account/application/use-case/api-usage";

/** The API tokens of the account, and what they were used for. */
export class AccountController {
  async listApiTokens(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(ListApiTokensUseCase);
    const data = await useCase.execute(req.auth.accountId);
    return res.status(200).json({ ok: true, data });
  }

  /** The only response that ever carries the clear token. */
  async createApiToken(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(CreateApiTokenUseCase);
    const data = await useCase.execute({
      ...req.body,
      accountId: req.auth.accountId,
      userId: req.auth.userId,
    });
    return res.status(201).json({ ok: true, data });
  }

  async revokeApiToken(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(RevokeApiTokenUseCase);
    await useCase.execute({
      accountId: req.auth.accountId,
      userId: req.auth.userId,
      tokenId: id,
    });
    return res.status(204).send();
  }

  /** The requests the account's tokens made in the last 24 hours. */
  async getApiUsage(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(GetApiUsageUseCase);
    const data = await useCase.execute(req.auth.accountId);
    return res.status(200).json({ ok: true, data });
  }
}
