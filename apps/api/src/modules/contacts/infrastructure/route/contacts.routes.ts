import { Router } from "express";
import { container } from "tsyringe";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import {
  BulkContactsDTOSchema,
  CreateContactDTOSchema,
  ListContactsDTOSchema,
  UpdateContactDTOSchema,
} from "@modules/contacts/application/dto/contact.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { ContactsController } from "../controller/contacts.controller";

const contactRoutes = Router();
const controller = container.resolve(ContactsController);

contactRoutes.use(authMiddleware());

// A POST: the filter carries lists of ids, too long for a query string.
contactRoutes.post(
  "/list",
  validateRequest({ body: ListContactsDTOSchema }),
  asyncHandler(controller.list.bind(controller)),
);

contactRoutes.post(
  "/bulk",
  validateRequest({ body: BulkContactsDTOSchema }),
  asyncHandler(controller.bulk.bind(controller)),
);

contactRoutes.post(
  "/",
  validateRequest({ body: CreateContactDTOSchema }),
  asyncHandler(controller.create.bind(controller)),
);

contactRoutes.get(
  "/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.get.bind(controller)),
);

contactRoutes.patch(
  "/:id",
  validateRequest({ params: UuidParamSchema, body: UpdateContactDTOSchema }),
  asyncHandler(controller.update.bind(controller)),
);

contactRoutes.delete(
  "/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.delete.bind(controller)),
);

export { contactRoutes };
