import { Request, Response } from "express";
import { container } from "tsyringe";
import {
  BulkContactsUseCase,
  CreateContactUseCase,
  DeleteContactUseCase,
  GetContactUseCase,
  ListContactsUseCase,
  UpdateContactUseCase,
} from "@modules/contacts/application/use-case/contacts";

/** The account's contacts, in the dashboard. */
export class ContactsController {
  async list(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(ListContactsUseCase)
      .execute({ ...req.body, accountId: req.auth.accountId });
    return res.status(200).json({ ok: true, data });
  }

  async get(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(GetContactUseCase)
      .execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data });
  }

  async create(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(CreateContactUseCase)
      .execute({ ...req.body, accountId: req.auth.accountId });
    return res.status(201).json({ ok: true, data });
  }

  async update(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(UpdateContactUseCase)
      .execute({ ...req.body, accountId: req.auth.accountId, id });
    return res.status(200).json({ ok: true, data });
  }

  async delete(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    await container
      .resolve(DeleteContactUseCase)
      .execute(req.auth.accountId, id);
    return res.status(204).send();
  }

  async bulk(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(BulkContactsUseCase)
      .execute({ ...req.body, accountId: req.auth.accountId });
    return res.status(200).json({ ok: true, data });
  }
}
