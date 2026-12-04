import { injectable } from "tsyringe";
import type {
  ErrorReportContext,
  IErrorReporter,
} from "@shared/provider/error-reporter.interface";
import { errorReporter } from "./index";

/** The error reporter as the modules reach it: behind a port, since they
 *  import nothing of `core/service`. */
@injectable()
export class FacadeErrorReporter implements IErrorReporter {
  report(error: unknown, context: ErrorReportContext, expected = false): void {
    const reported =
      error instanceof Error ? error : new Error("A non-error was thrown");
    void errorReporter.notify(reported, (event) => {
      event.severity = expected ? "warning" : "error";
      event.addMetadata("error", context);
    });
  }
}
