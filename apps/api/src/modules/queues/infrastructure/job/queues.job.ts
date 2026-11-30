import { container } from "tsyringe";
import { MaintainQueuesUseCase } from "@modules/queues/application/use-case/dead-letters";

let useCase: MaintainQueuesUseCase | null = null;

export function runQueueMaintenance(): Promise<void> {
  useCase ??= container.resolve(MaintainQueuesUseCase);
  return useCase.execute();
}
