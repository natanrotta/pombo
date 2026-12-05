import { Request, Response } from "express";
import { container } from "tsyringe";
import {
  CreateTagUseCase,
  DeleteTagUseCase,
  ListTagsUseCase,
  UpdateTagUseCase,
} from "@modules/contacts/application/use-case/tags";

/** The account's tags, to put on contacts. */
export class TagsController {
  async list(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(ListTagsUseCase)
      .execute(req.auth.accountId);
    return res.status(200).json({ ok: true, data });
  }

  async create(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(CreateTagUseCase)
      .execute({ ...req.body, accountId: req.auth.accountId });
    return res.status(201).json({ ok: true, data });
  }

  async update(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(UpdateTagUseCase)
      .execute({ ...req.body, accountId: req.auth.accountId, id });
    return res.status(200).json({ ok: true, data });
  }

  async delete(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    await container.resolve(DeleteTagUseCase).execute(req.auth.accountId, id);
    return res.status(204).send();
  }
}
