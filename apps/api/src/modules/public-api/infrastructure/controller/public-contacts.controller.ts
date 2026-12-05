import type { Request, Response } from "express";
import { container } from "tsyringe";
import type {
  ImportContactsDTO,
  ListContactsDTO,
  TagContactsDTO,
} from "@modules/contacts/application/dto/contact.dto";
import {
  BulkContactsUseCase,
  ImportContactsUseCase,
  ListContactsUseCase,
} from "@modules/contacts/application/use-case/contacts";
import { ListTagsUseCase } from "@modules/contacts/application/use-case/tags";
import { requireAccess } from "../middleware/api-token-auth.middleware";

/** `/api/v1/contacts` and `/api/v1/tags`: the account's contacts, whatever
 *  device the token is bound to. The route checks the `contacts` scope. */
export class PublicContactsController {
  async import(req: Request, res: Response): Promise<Response> {
    const { accountId } = requireAccess(req);
    const { contacts } = req.body as ImportContactsDTO;
    const data = await container
      .resolve(ImportContactsUseCase)
      .execute({ accountId, rows: contacts, source: "API" });
    return res.status(200).json({ ok: true, data });
  }

  async list(req: Request, res: Response): Promise<Response> {
    const { accountId } = requireAccess(req);
    const data = await container
      .resolve(ListContactsUseCase)
      .execute({ ...(req.body as ListContactsDTO), accountId });
    return res.status(200).json({ ok: true, data });
  }

  async tag(req: Request, res: Response): Promise<Response> {
    const { accountId } = requireAccess(req);
    const data = await container
      .resolve(BulkContactsUseCase)
      .execute({ ...(req.body as TagContactsDTO), accountId });
    return res.status(200).json({ ok: true, data });
  }

  async listTags(req: Request, res: Response): Promise<Response> {
    const { accountId } = requireAccess(req);
    const data = await container.resolve(ListTagsUseCase).execute(accountId);
    return res.status(200).json({ ok: true, data });
  }
}
