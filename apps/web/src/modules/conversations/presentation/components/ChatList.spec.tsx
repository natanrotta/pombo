import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { makeChat, makeMessage } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import { ChatList } from "./ChatList";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

type LastMessage = NonNullable<Chat["lastMessage"]>;

const message = (overrides: Partial<LastMessage> = {}): LastMessage => ({
  ...makeMessage(),
  errorReason: null,
  ...overrides,
});
const render = (overrides: Partial<Chat>) =>
  renderWithProviders(
    <ChatList
      chats={[
        makeChat({ lastMessageAt: "2026-01-01T12:00:00Z", ...overrides }),
      ]}
      deviceNames={new Map([["d1", "Vendas"]])}
      selectedId={null}
      onSelect={vi.fn()}
    />,
  );
const row = () => screen.getByRole("button");

describe("ChatList", () => {
  it("shows the last message we sent, and how far it got", () => {
    render({ lastMessage: message({ fromMe: true, status: "READ" }) });
    expect(row()).toHaveTextContent("oi");
    expect(screen.getByRole("img", { name: "Lida" })).toBeInTheDocument();
  });

  it("says which device the chat belongs to", () => {
    render({});
    expect(row()).toHaveTextContent("Dispositivo: Vendas");
  });

  it("selects one chat only, even when a person talks to two devices", () => {
    renderWithProviders(
      <ChatList
        chats={[
          makeChat({ id: "c1", deviceId: "d1" }),
          makeChat({ id: "c2", deviceId: "d2" }),
        ]}
        deviceNames={new Map()}
        selectedId="c2"
        onSelect={vi.fn()}
      />,
    );
    expect(
      screen
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-current")),
    ).toEqual([null, "true"]);
  });

  it("shows no mark and no author on what a person wrote to us", () => {
    render({ lastMessage: message() });
    // Only the type of the device.
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByRole("img", { name: "WhatsApp" })).toBeInTheDocument();
    expect(row()).not.toHaveTextContent("Ana: oi");
  });

  it("says who wrote it in a group", () => {
    const group = { jid: "1@g.us", name: "Família", isGroup: true };
    const { unmount } = render({ ...group, lastMessage: message() });
    expect(row()).toHaveTextContent("Ana: oi");
    unmount();
    render({ ...group, lastMessage: message({ fromMe: true }) });
    expect(row()).toHaveTextContent("Você: oi");
  });

  it("names a file with no caption, and a chat with nothing stored", () => {
    const { unmount } = render({
      lastMessage: message({ type: "image", content: { media: {} } }),
    });
    expect(row()).toHaveTextContent("Imagem");
    unmount();
    render({});
    expect(row()).toHaveTextContent("Sem mensagens");
  });

  it("shows what people wrote as text, never as markup", () => {
    const { container } = render({
      lastMessage: message({ content: { text: "<img src=x>" } }),
    });
    expect(row()).toHaveTextContent("<img src=x>");
    // Not the avatar's own image, which has no `src`.
    expect(container.querySelector("img[src='x']")).toBeNull();
  });

  it("counts what was not read only in an official chat", () => {
    const { unmount } = render({ unreadCount: 3 });
    expect(row()).not.toHaveTextContent("não lidas");
    unmount();
    render({ type: "WHATSAPP_OFFICIAL", jid: null, unreadCount: 120 });
    expect(row()).toHaveTextContent("99+120 mensagens não lidas");
    expect(
      screen.getByRole("img", { name: "API oficial" }),
    ).toBeInTheDocument();
  });

  it("marks a last message that failed", () => {
    render({
      type: "WHATSAPP_OFFICIAL",
      lastMessage: message({ fromMe: true, errorReason: "window_closed" }),
    });
    expect(screen.getByRole("img", { name: "Falhou" })).toBeInTheDocument();
  });

  it("has a title for an official contact with no name and no phone", () => {
    render({
      type: "WHATSAPP_OFFICIAL",
      jid: null,
      name: null,
      phone: null,
    });
    expect(row()).toHaveTextContent("Contato sem identificação");
  });
});
