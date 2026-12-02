import { Request, Response } from "express";
import { container } from "tsyringe";
import { UnauthorizedError } from "@shared/error";
import { ReceiveWebhookUseCase } from "@modules/whatsapp-official/application/use-case/webhooks";
import { refuseWebhook } from "@core/http/middlewares/meta-webhook-body.middleware";

/** What Meta calls. */
export class OfficialWebhookController {
  /** Meta wants its text back as it is, outside of our envelope. */
  async verify(req: Request, res: Response): Promise<Response> {
    const query = req.query as Record<string, unknown>;
    const challenge = query["hub.challenge"];
    const isMeta = container
      .resolve(ReceiveWebhookUseCase)
      .verify(query["hub.mode"], query["hub.verify_token"]);
    if (!isMeta || typeof challenge !== "string") return res.sendStatus(403);
    // As text, so whatever is in it is never a page.
    return res.status(200).type("text/plain").send(challenge);
  }

  async receive(req: Request, res: Response): Promise<Response> {
    const body: unknown = req.body;
    try {
      await container
        .resolve(ReceiveWebhookUseCase)
        // Without a body, the parser leaves an object.
        .execute(
          Buffer.isBuffer(body) ? body : Buffer.alloc(0),
          req.header("x-hub-signature-256"),
        );
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) throw error;
      return refuseWebhook(res);
    }
    return res.sendStatus(200);
  }
}
