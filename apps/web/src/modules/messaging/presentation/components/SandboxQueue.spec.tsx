import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppError } from "@/core/errors/AppError";
import { renderWithProviders } from "@/test/render";
import type {
  SandboxRow,
  UnconfirmedSend,
} from "@/modules/messaging/presentation/utils/sandboxRows";

const official = vi.hoisted(() => ({ getStatus: vi.fn() }));
vi.mock("@/core/di/repositories", () => ({ repositories: { official } }));

const { SandboxQueue } = await import("./SandboxQueue");

const unknown: UnconfirmedSend = {
  request: {
    deviceId: "o1",
    input: {
      to: { phone: "5511999998888" },
      message: { type: "text", text: "Oi" },
    },
    idempotencyKey: "k1",
  },
  place: { burst: "b1", index: 1 },
  phase: "unknown",
};
const sent: SandboxRow = {
  messageId: "o-1",
  status: "PENDING",
  deviceType: "WHATSAPP_OFFICIAL",
};

const onCheck = vi.fn();
const onDismiss = vi.fn();
const onClear = vi.fn();
const render = (items: SandboxRow[], isSending = false) =>
  renderWithProviders(
    <SandboxQueue
      items={items}
      isSending={isSending}
      onCheck={onCheck}
      onDismiss={onDismiss}
      onClear={onClear}
    />,
  );
const clearButton = () => screen.queryByRole("button", { name: "Limpar" });

beforeEach(() => {
  vi.resetAllMocks();
  official.getStatus.mockResolvedValue({ status: "READ", error: null });
});

describe("SandboxQueue", () => {
  it("a send with no answer can be checked, but not cleared", async () => {
    render([unknown]);
    expect(screen.getByText("Texto · +55 (11) 99999-8888")).toBeInTheDocument();
    expect(screen.getByText("Sem confirmação")).toBeInTheDocument();
    expect(screen.getByText(/não envia duas vezes/)).toBeInTheDocument();
    expect(clearButton()).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(onCheck).toHaveBeenCalledWith(unknown);
  });

  it("is not checked during another send", () => {
    render([unknown, sent], true);
    expect(screen.getByRole("button", { name: "Verificar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Descartar" })).toBeDisabled();
    expect(clearButton()).toBeInTheDocument();
  });

  it("is only dismissed after saying that it can be sent twice", async () => {
    render([unknown]);
    const dismiss = async () => {
      await userEvent.click(screen.getByRole("button", { name: "Descartar" }));
      return within(await screen.findByRole("alertdialog"));
    };
    let dialog = await dismiss();
    expect(dialog.getByText(/pode ter sido enviada/)).toHaveTextContent(
      "duas vezes",
    );
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(onDismiss).not.toHaveBeenCalled();

    dialog = await dismiss();
    await userEvent.click(dialog.getByRole("button", { name: "Descartar" }));
    expect(onDismiss.mock.calls).toEqual([["k1"]]);
  });

  it("one that was not sent says so, and can be cleared", () => {
    render([{ ...unknown, phase: "refused" }]);
    expect(screen.getByText("Não foi enviada.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Verificar" }),
    ).not.toBeInTheDocument();
    expect(clearButton()).toBeInTheDocument();
  });

  // Where it stops: `useOfficialMessages.spec.tsx`.
  it("a message is still followed after an error", async () => {
    official.getStatus.mockRejectedValue(
      new AppError("x", "UNKNOWN_ERROR", 502),
    );
    const { queryClient } = render([sent]);
    await waitFor(() =>
      expect(queryClient.getQueryCache().getAll()[0].state.status).toBe(
        "error",
      ),
    );
    expect(document.querySelectorAll(".chakra-spinner")).toHaveLength(1);
  });
});
