import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  makeInstagramDevice,
  makeInteraction,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  devices: { list: vi.fn() },
  instagram: { listInteractions: vi.fn(), reply: vi.fn(), hide: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { InstagramInteractionsPage } =
  await import("./InstagramInteractionsPage");

const { devices, instagram } = repositories;

const comment = makeInteraction({
  id: "ix1",
  text: "<b>Quanto custa?</b>",
  username: "ana",
});
const mention = makeInteraction({
  id: "ix2",
  kind: "MENTION",
  commentId: null,
  text: "Olha a @loja",
  username: "bia",
  canReplyInPublic: false,
  canReplyInPrivate: false,
  canHide: false,
  permalink: null,
});

const render = () => renderWithProviders(<InstagramInteractionsPage />);
const card = (text: string | RegExp) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-cy="instagram-interaction"]',
    ),
  ].find((item) => within(item).queryByText(text))!;

beforeEach(() => {
  vi.resetAllMocks();
  devices.list.mockResolvedValue([
    makeInstagramDevice({ id: "i1", name: "Loja IG" }),
    makeWhatsAppDevice({ id: "d1", name: "Vendas" }),
  ]);
  instagram.listInteractions.mockResolvedValue({
    interactions: [comment, mention],
    nextBefore: null,
  });
});

describe("InstagramInteractionsPage", () => {
  it("lists the comments and mentions as plain text, with the post link", async () => {
    render();
    expect(await screen.findByText("<b>Quanto custa?</b>")).toBeInTheDocument();
    expect(screen.getByText("@ana")).toBeInTheDocument();
    const link = within(card("@ana")).getByRole("link", {
      name: /Abrir a publicação/,
    });
    expect(link).toHaveAttribute("href", comment.permalink);
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    // A mention offers none of the actions of a comment.
    for (const name of ["Responder em público", "Responder no privado"]) {
      expect(within(card("@bia")).getByRole("button", { name })).toBeDisabled();
    }
    expect(
      within(card("@bia")).queryByRole("button", { name: "Ocultar" }),
    ).not.toBeInTheDocument();
  });

  it("filters by account and kind, and only offers Instagram accounts", async () => {
    render();
    await screen.findByText("@ana");
    const account = screen.getByRole("combobox", { name: "Conta" });
    expect(within(account).queryByText("Vendas")).not.toBeInTheDocument();
    await userEvent.selectOptions(account, "i1");
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Tipo" }),
      "MENTION",
    );
    await waitFor(() =>
      expect(instagram.listInteractions).toHaveBeenLastCalledWith(
        { deviceId: "i1", kind: "MENTION", limit: 20 },
        expect.anything(),
      ),
    );
  });

  it("loads the next page with its cursor", async () => {
    instagram.listInteractions
      .mockResolvedValueOnce({ interactions: [comment], nextBefore: "c-1" })
      .mockResolvedValueOnce({ interactions: [mention], nextBefore: null });
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Carregar mais" }),
    );
    expect(await screen.findByText("@bia")).toBeInTheDocument();
    expect(instagram.listInteractions.mock.calls[1][0]).toEqual({
      before: "c-1",
      limit: 20,
    });
    expect(
      screen.queryByRole("button", { name: "Carregar mais" }),
    ).not.toBeInTheDocument();
  });

  it("answers in private, counting bytes, and shows the answer", async () => {
    instagram.reply.mockResolvedValue({
      ...comment,
      canReplyInPrivate: false,
      replies: [
        {
          id: "r1",
          kind: "PRIVATE",
          text: "Te chamei no direct",
          source: "dashboard",
          status: "SERVER_ACK",
          errorReason: null,
          createdAt: "2026-01-01T12:01:00Z",
        },
      ],
    });
    render();
    await screen.findByText("@ana");
    await userEvent.click(
      within(card("@ana")).getByRole("button", {
        name: "Responder no privado",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Resposta" }),
      "Te chamei no direct",
    );
    expect(within(dialog).getByText("19/1000 bytes")).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Enviar" }),
    );

    await waitFor(() =>
      expect(instagram.reply).toHaveBeenCalledWith(
        comment,
        { kind: "PRIVATE", text: "Te chamei no direct" },
        expect.any(String),
      ),
    );
    expect(await screen.findByText("Te chamei no direct")).toBeInTheDocument();
    expect(
      within(card("@ana")).getByRole("button", {
        name: "Responder no privado",
      }),
    ).toBeDisabled();
  });

  it("hides a comment and can show it again", async () => {
    instagram.hide.mockResolvedValue({ ...comment, isHidden: true });
    render();
    await screen.findByText("@ana");
    await userEvent.click(
      within(card("@ana")).getByRole("button", { name: "Ocultar" }),
    );
    expect(instagram.hide).toHaveBeenCalledWith(comment, true);
    expect(
      await within(card("@ana")).findByRole("button", { name: "Mostrar" }),
    ).toBeInTheDocument();
    expect(within(card("@ana")).getByText("Oculto")).toBeInTheDocument();
  });

  // ── Negative path ──
  it("keeps the modal open when Meta refuses the answer", async () => {
    instagram.reply.mockRejectedValue(
      new AppError(
        "Já respondido",
        ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
        409,
      ),
    );
    render();
    await screen.findByText("@ana");
    await userEvent.click(
      within(card("@ana")).getByRole("button", {
        name: "Responder em público",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("textbox"), "Oi");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Enviar" }),
    );
    await waitFor(() => expect(instagram.reply).toHaveBeenCalled());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("tries again with a new key after a refusal, never with a lost one", async () => {
    instagram.reply
      .mockRejectedValueOnce(
        new AppError("Recusado", ErrorCodes.META_REQUEST_FAILED, 422),
      )
      .mockRejectedValue(
        new AppError("Sem resposta", ErrorCodes.META_UNAVAILABLE, 503),
      );
    render();
    await screen.findByText("@ana");
    await userEvent.click(
      within(card("@ana")).getByRole("button", {
        name: "Responder em público",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("textbox"), "Oi");
    const send = () =>
      userEvent.click(within(dialog).getByRole("button", { name: "Enviar" }));
    const keys = () =>
      instagram.reply.mock.calls.map((call: unknown[]) => call[2]);
    await send();
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(1));
    await send();
    // The 503 is asked again once by itself, with the same key.
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(3));
    await send();
    await waitFor(() => expect(instagram.reply).toHaveBeenCalledTimes(5));
    const [refused, lost, retry, again] = keys();
    expect(lost).not.toBe(refused);
    expect(retry).toBe(lost);
    expect(again).toBe(lost);
  });

  it("says when there is no Instagram account yet", async () => {
    devices.list.mockResolvedValue([makeWhatsAppDevice()]);
    render();
    expect(
      await screen.findByText("Nenhuma conta do Instagram"),
    ).toBeInTheDocument();
    expect(instagram.listInteractions).not.toHaveBeenCalled();
  });

  it("says when nothing arrived yet", async () => {
    instagram.listInteractions.mockResolvedValue({
      interactions: [],
      nextBefore: null,
    });
    render();
    expect(
      await screen.findByText("Nenhum comentário ainda"),
    ).toBeInTheDocument();
  });
});
