import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { ChatList } from "./ChatList";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";

const message = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m",
  chatJid: "ana@lid",
  waMessageId: "WA",
  senderName: "Ana",
  fromMe: false,
  status: null,
  type: "text",
  content: { text: "oi" },
  sentAt: "2026-01-01T12:00:00Z",
  ...overrides,
});
const render = (overrides: Partial<Chat>) =>
  renderWithProviders(
    <ChatList
      chats={[
        {
          deviceId: "d1",
          jid: "ana@lid",
          phone: "5511999990000",
          name: "Ana",
          isGroup: false,
          lastMessageAt: "2026-01-01T12:00:00Z",
          lastInboundAt: null,
          lastMessage: null,
          ...overrides,
        },
      ]}
      deviceNames={new Map([["d1", "Vendas"]])}
      selectedKey={null}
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
    const chat = (deviceId: string): Chat => ({
      deviceId,
      jid: "ana@lid",
      phone: null,
      name: "Ana",
      isGroup: false,
      lastMessageAt: null,
      lastInboundAt: null,
      lastMessage: null,
    });
    renderWithProviders(
      <ChatList
        chats={[chat("d1"), chat("d2")]}
        deviceNames={new Map()}
        selectedKey="d2:ana@lid"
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
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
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
});
