import { container } from "tsyringe";
import { CheckProblemsUseCase } from "@modules/alerts/application/use-case/alerts";

let check: CheckProblemsUseCase | null = null;

/** Looks for problems and e-mails the operator. Always the same instance: it
 *  remembers when the database stopped answering. */
export async function runAlerts(): Promise<void> {
  check ??= container.resolve(CheckProblemsUseCase);
  await check.execute();
}
