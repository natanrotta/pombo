import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeChat, makeMessage } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import { ChatListRow } from "./ChatListRow";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

type LastMessage = NonNullable<Chat["lastMessage"]>;

const NOW = Date.parse("2026-01-01T12:30:00Z");

const message = (overrides: Partial<LastMessage> = {}): LastMessage => ({
  ...makeMessage(),
  errorReason: null,
  ...overrides,
});
const render = (
  overrides: Partial<Chat>,
  props: { now?: number; isSelected?: boolean } = {},
) =>
  renderWithProviders(
    <ChatListRow
      chat={makeChat({ lastMessageAt: "2026-01-01T12:00:00Z", ...overrides })}
      optionId="row"
      position={1}
      setSize={1}
      deviceName="Vendas"
      isSelected={props.isSelected ?? false}
      isActive={false}
      now={props.now ?? NOW}
      onOpen={vi.fn()}
      onHover={vi.fn()}
    />,
  );
const row = () => screen.getByRole("option");

describe("ChatListRow", () => {
  // Its fill is `bg.selected` (its text on it is checked by `tokenContract`);
  // jsdom cannot read Chakra's styles.
  it("marks the open chat, and shows it no count while it is read", () => {
    const official = {
      type: "WHATSAPP_OFFICIAL" as const,
      jid: null,
      unreadCount: 2,
    };
    const { unmount } = render(official);
    expect(row()).toHaveTextContent("2 mensagens não lidas");
    expect(row()).not.toHaveAttribute("data-selected");
    unmount();
    render(official, { isSelected: true });
    expect(row()).toHaveAttribute("aria-selected", "true");
    expect(row()).toHaveAttribute("data-selected");
    expect(row()).not.toHaveTextContent(/não lidas?/i);
  });

  it("shows the last message we sent, and how far it got", () => {
    render({ lastMessage: message({ fromMe: true, status: "READ" }) });
    expect(row()).toHaveTextContent("oi");
    expect(screen.getByRole("img", { name: "Lida" })).toBeInTheDocument();
  });

  it("says the channel and the device on the seal of the avatar", () => {
    render({});
    expect(
      screen.getByRole("img", { name: "WhatsApp · Vendas" }),
    ).toBeInTheDocument();
  });

  it("shows the time of the last message, or how long the person waits instead", () => {
    const clock = /\d{2}:\d{2}/;
    const { unmount } = render({});
    expect(row()).toHaveTextContent(clock);
    unmount();
    render({ waitingSince: "2026-01-01T10:05:00Z" });
    expect(row()).toHaveTextContent("Aguardando resposta há 2 h");
    expect(row()).not.toHaveTextContent(clock);
  });

  it("shows no mark and no author on what a person wrote to us", () => {
    render({ lastMessage: message() });
    // Only the seal of the channel.
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(row()).not.toHaveTextContent("Ana: oi");
  });

  it("says who wrote it in a group", () => {
    const group = { jid: "1@g.us", name: "Família", isGroup: true };
    const { unmount } = render({ ...group, lastMessage: message() });
    expect(row()).toHaveTextContent("Grupo: Família");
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
    expect(container.querySelector("img[src='x']")).toBeNull();
  });

  it("counts what was not read only in an official chat", () => {
    const { unmount } = render({ unreadCount: 3 });
    expect(row()).not.toHaveTextContent("não lidas");
    unmount();
    render({ type: "WHATSAPP_OFFICIAL", jid: null, unreadCount: 120 });
    expect(row()).toHaveTextContent("99+120 mensagens não lidas");
    expect(
      screen.getByRole("img", { name: "API oficial · Vendas" }),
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

  it.each([
    ["comment", "Comentário na publicação"],
    ["mention", "Menção no story"],
  ] as const)("marks a chat whose last %s is on a post", (type, name) => {
    render({
      type: "INSTAGRAM",
      hasPostMessages: true,
      lastMessage: message({ type, content: { text: "lindo" } }),
    });
    expect(screen.getByRole("img", { name })).toBeInTheDocument();
  });

  it("opens on a click, and is the open one when selected", async () => {
    const onOpen = vi.fn();
    const chat = makeChat({ id: "c1" });
    renderWithProviders(
      <ChatListRow
        chat={chat}
        optionId="row"
        position={1}
        setSize={1}
        deviceName={undefined}
        isSelected
        isActive={false}
        now={NOW}
        onOpen={onOpen}
        onHover={vi.fn()}
      />,
    );
    expect(row()).toHaveAttribute("aria-selected", "true");
    await userEvent.click(row());
    expect(onOpen).toHaveBeenCalledWith(chat);
  });
});
