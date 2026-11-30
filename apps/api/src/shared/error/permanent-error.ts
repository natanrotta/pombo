import { InternalError } from "./app-error";

/** In a job: trying again would fail the same way. */
export class PermanentError extends InternalError {}
