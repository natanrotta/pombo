import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { makeInteraction } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  instagram: { reply: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));
const toaster = vi.hoisted(() => ({ create: vi.fn(), isVisible: vi.fn() }));
vi.mock("@/components/ui/toaster", () => ({ toaster }));

const { InteractionReplyDialog } = await import("./InteractionReplyDialog");
const { instagram } = repositories;

const interaction = makeInteraction({ id: "ix1", username: "ana" });

function renderDialog(kind: "PUBLIC" | "PRIVATE") {
  const onClose = vi.fn();
  renderWithProviders(
    <InteractionReplyDialog ask={{ interaction, kind }} onClose={onClose} />,
  );
  return { onClose };
}

const field = (name: string) => screen.getByRole("textbox", { name });

describe("InteractionReplyDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    instagram.reply.mockResolvedValue(interaction);
  });

  it("renders nothing while there is nothing to answer", () => {
    renderWithProviders(
      <InteractionReplyDialog ask={null} onClose={() => undefined} />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("answers a comment in public, then closes and says so", async () => {
    const { onClose } = renderDialog("PUBLIC");
    expect(screen.getByText("@ana")).toBeInTheDocument();
    expect(screen.getByText("Quanto custa?")).toBeInTheDocument();
    expect(
      screen.getByText(/Aparece como resposta embaixo do comentário/),
    ).toBeInTheDocument();

    await userEvent.type(field("Responder em público"), "R$ 50{Enter}");

    await waitFor(() =>
      expect(instagram.reply).toHaveBeenCalledWith(
        interaction,
        { kind: "PUBLIC", text: "R$ 50" },
        expect.any(String),
      ),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(toaster.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Resposta publicada." }),
    );
  });

  it("answers in private with the send button", async () => {
    const { onClose } = renderDialog("PRIVATE");
    const send = screen.getByRole("button", { name: "Enviar" });
    expect(send).toBeDisabled();

    await userEvent.type(field("Responder no privado"), "Te chamei");
    await userEvent.click(send);

    await waitFor(() =>
      expect(instagram.reply).toHaveBeenCalledWith(
        interaction,
        { kind: "PRIVATE", text: "Te chamei" },
        expect.any(String),
      ),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("keeps the text when the answer is refused, and sends it again with the same key", async () => {
    instagram.reply.mockRejectedValueOnce(
      new AppError("Sem acesso", ErrorCodes.RECIPIENT_NOT_KNOWN, 422),
    );
    const { onClose } = renderDialog("PUBLIC");

    await userEvent.type(field("Responder em público"), "Oi{Enter}");
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(field("Responder em público")).toHaveValue("Oi");

    await userEvent.type(field("Responder em público"), "{Enter}");
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(2));
    const [first, second] = instagram.reply.mock.calls;
    expect(second[2]).toBe(first[2]);
  });

  it("takes a new key for another text, and after Meta refused the last one", async () => {
    instagram.reply
      .mockRejectedValueOnce(
        new AppError("Sem acesso", ErrorCodes.RECIPIENT_NOT_KNOWN, 422),
      )
      .mockRejectedValueOnce(
        new AppError("Falhou", ErrorCodes.META_REQUEST_FAILED, 422),
      );
    renderDialog("PUBLIC");

    await userEvent.type(field("Responder em público"), "Oi{Enter}");
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(1));
    await userEvent.type(field("Responder em público"), "!{Enter}");
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(2));
    await userEvent.type(field("Responder em público"), "{Enter}");
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(3));

    const keys = instagram.reply.mock.calls.map((call) => call[2]);
    expect(keys[1]).not.toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });
});
