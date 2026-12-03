import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import {
  INSTAGRAM_CONTEXTS,
  STORED_MESSAGE_TYPES,
  type StoredContent,
  type StoredMessageType,
} from "@pingo/shared-types";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { ChatBubble } from "./ChatBubble";
import type { BubbleMessage } from "./bubbleKind";

function message(overrides: Partial<BubbleMessage> = {}): BubbleMessage {
  return {
    type: "text",
    content: { text: "Olá" },
    fromMe: false,
    status: null,
    sentAt: "2026-03-12T14:05:00.000Z",
    editedAt: null,
    deletedAt: null,
    deletedScope: null,
    reactions: [],
    error: null,
    senderName: null,
    ...overrides,
  };
}

/** The element of a `data-cy`, which is the app's test-id attribute. */
function byCy(id: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-cy="${id}"]`);
  if (!element) throw new Error(`No [data-cy="${id}"]`);
  return element;
}

function queryCy(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-cy="${id}"]`);
}

function bubble() {
  return byCy("chat-bubble");
}

describe("ChatBubble", () => {
  it("draws a received text with its time and no tick", () => {
    renderWithProviders(<ChatBubble message={message()} />);

    expect(bubble()).toHaveAttribute("data-kind", "text");
    expect(bubble()).not.toHaveAttribute("data-from-me");
    expect(screen.getByText("Olá")).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /Lida|Entregue|Enviada/ }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["PENDING", "Enviando"],
    ["SERVER_ACK", "Enviada"],
    ["DELIVERY_ACK", "Entregue"],
    ["READ", "Lida"],
    ["FAILED", "Não enviada"],
  ] as const)(
    "names the tick of a message of ours that is %s",
    (status, label) => {
      renderWithProviders(
        <ChatBubble message={message({ fromMe: true, status })} />,
      );

      expect(
        within(byCy("bubble-meta")).getByRole("img", { name: label }),
      ).toBeInTheDocument();
    },
  );

  it("marks an edited message", () => {
    renderWithProviders(
      <ChatBubble
        message={message({ editedAt: "2026-03-12T14:06:00.000Z" })}
      />,
    );

    expect(screen.getByText("Editada")).toBeInTheDocument();
  });

  it("keeps a deleted message's place without its content or reactions", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          content: null,
          deletedAt: "2026-03-12T14:06:00.000Z",
          deletedScope: "everyone",
          reactions: [
            {
              emoji: "👍",
              fromMe: false,
              senderName: null,
              reactedAt: "2026-03-12T14:06:00.000Z",
            },
          ],
        })}
      />,
    );

    expect(bubble()).toHaveAttribute("data-kind", "deleted");
    expect(screen.getByText("Mensagem apagada")).toBeInTheDocument();
    expect(queryCy("bubble-reactions")).not.toBeInTheDocument();
  });

  it("says when we deleted it only in Pingo", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          content: null,
          deletedAt: "2026-03-12T14:06:00.000Z",
          deletedScope: "me",
        })}
      />,
    );

    expect(screen.getByText("Você apagou esta mensagem")).toBeInTheDocument();
  });

  it("groups the reactions on the bubble", () => {
    const at = "2026-03-12T14:06:00.000Z";
    renderWithProviders(
      <ChatBubble
        message={message({
          reactions: [
            { emoji: "❤️", fromMe: false, senderName: "Ana", reactedAt: at },
            { emoji: "❤️", fromMe: true, senderName: null, reactedAt: at },
            { emoji: "👍", fromMe: false, senderName: "Bruno", reactedAt: at },
          ],
        })}
      />,
    );

    expect(
      screen.getByRole("img", { name: "Reações: ❤️ 2 👍" }),
    ).toHaveAttribute("title", "Ana, Bruno");
  });

  it("shows the quote and, in a group, the author", () => {
    renderWithProviders(
      <ChatBubble
        message={message({ senderName: "Bruno Lima" })}
        showAuthor
        quote={{ text: "Abrimos às 8h", fromMe: true }}
      />,
    );

    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    const quote = byCy("bubble-quote");
    expect(within(quote).getByText("Você")).toBeInTheDocument();
    expect(within(quote).getByText("Abrimos às 8h")).toBeInTheDocument();
  });

  it("explains a failure and offers the retry", async () => {
    const onRetry = vi.fn();
    renderWithProviders(
      <ChatBubble
        message={message({ fromMe: true, status: "FAILED" })}
        errorText="fora da janela de 24 h"
        onRetry={onRetry}
      />,
    );

    expect(
      screen.getByText("Não enviada · fora da janela de 24 h"),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Tentar novamente" }),
    );
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("marks a GIF and keeps its place while the file is not there", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "video",
          content: { media: { gif: true, mimeType: "video/mp4" } },
        })}
      />,
    );

    expect(bubble()).toHaveAttribute("data-kind", "gif");
    expect(byCy("gif-mark")).toHaveTextContent("GIF");
  });

  it("plays a GIF in a loop without sound", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "video",
          content: { media: { gif: true, mimeType: "video/mp4" } },
        })}
        mediaSrc="/media/1"
      />,
    );

    const video = screen.getByLabelText("GIF") as HTMLVideoElement;
    expect(video.loop).toBe(true);
    expect(video.muted).toBe(true);
  });

  it("draws Instagram's heart without a bubble, from the stored text", () => {
    renderWithProviders(
      <ChatBubble
        message={message({ content: { text: "\u2764\ufe0f" } })}
        channel="INSTAGRAM"
      />,
    );
    expect(screen.getByRole("img", { name: "Coração" })).toBeInTheDocument();
    expect(bubble()).toHaveAttribute("data-kind", "heart");
  });

  it("keeps the same emoji on WhatsApp a text", () => {
    renderWithProviders(
      <ChatBubble
        message={message({ content: { text: "\u2764\ufe0f" } })}
        channel="WHATSAPP"
      />,
    );
    expect(
      screen.queryByRole("img", { name: "Coração" }),
    ).not.toBeInTheDocument();
    expect(bubble()).toHaveAttribute("data-kind", "text");
  });

  it("draws WhatsApp's formatting as elements, with no slant and no markup", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          content: { text: "*Pix* _hoje_ ~ontem~ ```<b>x</b>```" },
        })}
        channel="WHATSAPP_OFFICIAL"
      />,
    );
    expect(screen.getByText("Pix").tagName).toBe("STRONG");
    const emphasis = screen.getByText("hoje");
    expect(emphasis.tagName).toBe("EM");
    expect(getComputedStyle(emphasis).fontStyle).not.toBe("italic");
    expect(screen.getByText("ontem").tagName).toBe("S");
    expect(screen.getByText("<b>x</b>").tagName).toBe("CODE");
    expect(bubble().querySelector("b")).toBeNull();
  });

  it("leaves Instagram's stars and underscores as they were written", () => {
    renderWithProviders(
      <ChatBubble
        message={message({ content: { text: "*Pix* _hoje_" } })}
        channel="INSTAGRAM"
      />,
    );
    expect(screen.getByText("*Pix* _hoje_")).toBeInTheDocument();
  });

  it("names a message it cannot show", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "unsupported",
          content: { unsupported: { kind: "poll" } },
        })}
      />,
    );

    expect(
      screen.getByText("Mensagem não suportada (poll)"),
    ).toBeInTheDocument();
  });

  it("shows a template's badge, header, footer and buttons", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "template",
          fromMe: true,
          content: {
            text: "Sua aula está confirmada.",
            template: {
              name: "lembrete",
              header: "Lembrete",
              footer: "Cuidda",
              buttons: ["Confirmar", "Remarcar"],
            },
          },
        })}
      />,
    );

    expect(screen.getByText("Modelo")).toBeInTheDocument();
    expect(screen.getByText("Lembrete")).toBeInTheDocument();
    expect(screen.getByText("Cuidda")).toBeInTheDocument();
    const actions = byCy("bubble-actions");
    expect(within(actions).getByText("Confirmar")).toBeInTheDocument();
    expect(within(actions).getByText("Remarcar")).toBeInTheDocument();
  });

  it("opens only an http link button, in a new tab", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "interactive",
          content: {
            text: "Veja",
            interactive: {
              kind: "cta_url",
              buttons: [
                { title: "Agenda", url: "https://example.com/agenda" },
                { title: "Perigo", url: "javascript:alert(1)" },
              ],
            },
          },
        })}
      />,
    );

    const link = screen.getByRole("link", { name: "Abrir Agenda" });
    expect(link).toHaveAttribute("href", "https://example.com/agenda");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      screen.queryByRole("link", { name: "Abrir Perigo" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Perigo")).toBeInTheDocument();
  });

  it("shows the list's button", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "interactive",
          content: {
            text: "Escolha",
            interactive: {
              kind: "list",
              list: { button: "Ver horários", sections: [] },
            },
          },
        })}
      />,
    );

    expect(
      within(byCy("bubble-actions")).getByText("Ver horários"),
    ).toBeInTheDocument();
  });

  it("shows a list's sections and options, read-only, from its button", async () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "interactive",
          content: {
            text: "Escolha um horário",
            interactive: {
              kind: "list",
              header: "Agenda",
              footer: "Sábado",
              list: {
                button: "Ver horários",
                sections: [
                  {
                    title: "Manhã",
                    rows: [
                      { id: "8", title: "8h", description: "Turma iniciante" },
                    ],
                  },
                ],
              },
            },
          },
        })}
      />,
    );

    expect(screen.getByText("Agenda")).toBeInTheDocument();
    expect(screen.getByText("Sábado")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Ver horários" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(byCy("bubble-list-menu")).not.toBeVisible();

    await userEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const menu = byCy("bubble-list-menu");
    expect(menu).toBeVisible();
    expect(within(menu).getByText("Manhã")).toBeInTheDocument();
    expect(within(menu).getByText("8h")).toBeInTheDocument();
    expect(within(menu).getByText("Turma iniciante")).toBeInTheDocument();
    expect(within(menu).queryByRole("button")).not.toBeInTheDocument();
  });

  it("goes to the quoted message when the caller can", async () => {
    const onOpen = vi.fn();
    renderWithProviders(
      <ChatBubble
        message={message({ content: { text: "Combinado" } })}
        quote={{ author: "Ana", text: "Às 10h?", fromMe: false, onOpen }}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", {
        name: "Ir para a mensagem de Ana: Às 10h?",
      }),
    );
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("quotes above the bubble on Instagram, saying who answered whom", async () => {
    const onOpen = vi.fn();
    renderWithProviders(
      <ChatBubble
        channel="INSTAGRAM"
        message={message({ fromMe: true, content: { text: "Temos sim" } })}
        quote={{
          author: null,
          text: "Tem no azul?",
          fromMe: false,
          onOpen,
          label: "Você respondeu a Ana",
        }}
      />,
    );

    const quote = byCy("bubble-quote");
    expect(quote).toHaveAttribute("data-variant", "instagram");
    expect(within(quote).getByText("Você respondeu a Ana")).toBeInTheDocument();
    // Outside the bubble's box, above it.
    const text = screen.getByText("Temos sim");
    expect(quote.contains(text)).toBe(false);
    expect(
      quote.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await userEvent.click(
      within(quote).getByRole("button", {
        name: "Ir para a mensagem respondida: Tem no azul?",
      }),
    );
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("names whose message a quote goes to: ours, or one without a name", () => {
    const onOpen = vi.fn();
    const { unmount } = renderWithProviders(
      <ChatBubble
        message={message({ content: { text: "Isso" } })}
        quote={{ author: "Ana", text: "Às 10h?", fromMe: true, onOpen }}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Ir para a sua mensagem: Às 10h?" }),
    ).toBeInTheDocument();
    unmount();

    renderWithProviders(
      <ChatBubble
        message={message({ content: { text: "Isso" } })}
        quote={{ author: null, text: "Às 10h?", fromMe: false, onOpen }}
      />,
    );
    expect(
      screen.getByRole("button", {
        name: "Ir para a mensagem respondida: Às 10h?",
      }),
    ).toBeInTheDocument();
  });

  it("shows a quote it cannot reach as plain text, without a name", () => {
    renderWithProviders(
      <ChatBubble
        message={message({ content: { text: "Combinado" } })}
        quote={{ text: "Mensagem anterior não carregada", fromMe: false }}
      />,
    );

    expect(byCy("bubble-quote").tagName).not.toBe("BUTTON");
    expect(byCy("bubble-quote")).toHaveTextContent(
      "Mensagem anterior não carregada",
    );
  });

  it("opens a sticker larger", async () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "sticker",
          content: { media: { mimeType: "image/webp" } },
        })}
        mediaSrc="/media/3"
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Ampliar figurinha" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Figurinha" });
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", "/media/3");
  });

  it("keeps a sticker's square when the channel no longer has it", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "sticker",
          content: { media: { mimeType: "image/webp" } },
        })}
        mediaSrc="/media/3"
        mediaStatus="unavailable"
      />,
    );

    expect(byCy("bubble-sticker")).toHaveTextContent("Mídia indisponível");
    expect(document.querySelector("img")).toBeNull();
  });

  it("says a document is gone instead of offering it", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "document",
          content: {
            media: { fileName: "contrato.pdf", mimeType: "application/pdf" },
          },
        })}
        mediaSrc="/media/2"
        mediaStatus="unavailable"
      />,
    );

    expect(screen.getByText("PDF · Mídia indisponível")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("puts the card of an Instagram comment above the text, on its side", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "comment",
          content: {
            text: "Quanto custa?",
            instagram: {
              post: {
                title: "Aula nova",
                permalink: "https://www.instagram.com/p/x/",
              },
            },
          },
        })}
      />,
    );

    const card = byCy("instagram-context-card");
    expect(
      within(card).getByText("Comentou na sua publicação"),
    ).toBeInTheDocument();
    expect(within(card).getByText("Aula nova")).toBeInTheDocument();
    expect(
      within(card).getByRole("link", { name: "Abrir no Instagram" }),
    ).toHaveAttribute("href", "https://www.instagram.com/p/x/");
    expect(screen.getByText("Quanto custa?")).toBeInTheDocument();
  });

  it("draws a story mention as its card alone", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          content: {
            instagram: {
              context: "story_mention",
              post: { username: "ana.pilates" },
            },
          },
        })}
      />,
    );

    const card = byCy("instagram-context-card");
    expect(within(card).getByText("@ana.pilates")).toBeInTheDocument();
    expect(
      within(card).getByText("Mencionou você no story"),
    ).toBeInTheDocument();
    // No text: no bubble under the card.
    expect(queryCy("bubble-meta")).not.toBeInTheDocument();
  });

  it("labels a reply to a story", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          content: {
            text: "Amei!",
            instagram: { context: "story_reply", post: {} },
          },
        })}
      />,
    );

    // Said once, by the card: no badge in the bubble.
    expect(screen.getAllByText("Respondeu ao seu story")).toHaveLength(1);
    expect(screen.getByText("Amei!")).toBeInTheDocument();
  });

  it("shows a place with a link to the map", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "location",
          content: {
            location: {
              latitude: -23.5613,
              longitude: -46.6565,
              name: "Cuidda",
            },
          },
        })}
      />,
    );

    expect(screen.getByText("Cuidda")).toBeInTheDocument();
    expect(screen.getByText("-23.5613, -46.6565")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Abrir no mapa/ })).toHaveAttribute(
      "target",
      "_blank",
    );
  });

  it("lists every shared contact", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "contact",
          content: {
            contacts: [
              { name: "Carla", phones: ["5511988887777"] },
              { phones: [] },
            ],
          },
        })}
      />,
    );

    expect(screen.getByText("2 contatos")).toBeInTheDocument();
    expect(screen.getByText("Carla")).toBeInTheDocument();
    expect(screen.getByText("Contato sem nome")).toBeInTheDocument();
  });

  it("reads a contact's number from its vCard when the phones are missing", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "contact",
          content: {
            contacts: [
              {
                name: "Recepção",
                vcard:
                  "BEGIN:VCARD\nFN:Recepção\nTEL;type=WORK;waid=551133334444:+55 11 3333-4444\nEND:VCARD",
              },
            ],
          },
        })}
      />,
    );

    expect(screen.getByText(/3333-4444/)).toBeInTheDocument();
  });

  it("never puts a file address other than a path, http(s) or blob in an href", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "document",
          content: { media: { fileName: "a.pdf" } },
        })}
        mediaSrc="javascript:alert(1)"
      />,
    );

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("draws a story's picture as an image, inside its ring", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          content: {
            text: "Amei!",
            instagram: { context: "story_reply", post: {} },
          },
        })}
        previewSrc="/api/instagram/devices/1/posts/2/preview"
      />,
    );

    const picture = byCy("instagram-context-card").querySelector("img");
    expect(picture).toHaveAttribute(
      "src",
      "/api/instagram/devices/1/posts/2/preview",
    );
  });

  it("shows a document's kind, name and size", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "document",
          content: {
            media: {
              fileName: "contrato.pdf",
              mimeType: "application/pdf",
              sizeBytes: 248_000,
            },
          },
        })}
        mediaSrc="/media/2"
      />,
    );

    expect(screen.getByText("contrato.pdf")).toBeInTheDocument();
    expect(screen.getByText("PDF · 242 KB")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Baixar contrato.pdf" }),
    ).toHaveAttribute("href", "/media/2");
  });

  it("says a voice note is one, and rests its play button without a file", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "audio",
          content: { media: { voice: true, seconds: 14 } },
        })}
      />,
    );

    expect(
      screen.getByRole("img", { name: "Mensagem de voz" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0:14")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reproduzir mensagem de voz" }),
    ).toBeDisabled();
  });

  it("shows the person's choice", () => {
    renderWithProviders(
      <ChatBubble
        message={message({
          type: "interactive",
          content: { reply: { kind: "button", title: "Presencial" } },
        })}
      />,
    );

    expect(screen.getByText("Escolheu")).toBeInTheDocument();
    expect(screen.getByText("Presencial")).toBeInTheDocument();
  });
});

/** One row of every stored type, every Instagram context and a few degraded
 *  shapes: each draws something a reader can see or hear. */
const ROWS: {
  name: string;
  type: StoredMessageType;
  content: StoredContent | null;
}[] = [
  ...STORED_MESSAGE_TYPES.map((type) => ({
    name: type,
    type,
    content: { text: "Oi" } as StoredContent,
  })),
  ...STORED_MESSAGE_TYPES.map((type) => ({
    name: `${type} without content`,
    type,
    content: {} as StoredContent,
  })),
  ...INSTAGRAM_CONTEXTS.map((context) => ({
    name: `text in the ${context} context`,
    type: "text" as const,
    content: { instagram: { context } } as StoredContent,
  })),
  { name: "unreadable content", type: "text", content: null },
  {
    name: "a referral",
    type: "text",
    content: { text: "Vi o anúncio", referral: { sourceType: "ad" } },
  },
  { name: "an unknown type", type: "poll" as StoredMessageType, content: {} },
];

describe("ChatBubble on every shape", () => {
  it.each(ROWS.map((row) => [row.name, row]))("draws %s", (_name, row) => {
    renderWithProviders(
      <ChatBubble
        message={message({ type: row.type, content: row.content })}
        channel="INSTAGRAM"
      />,
    );

    const drawn = document.querySelector<HTMLElement>(
      '[data-cy="chat-bubble"], [data-cy="instagram-context-card"]',
    );
    expect(drawn).not.toBeNull();
    const said =
      (drawn?.textContent ?? "").replace(/\d{1,2}:\d{2}/, "").trim() ||
      drawn?.querySelector("[role=img]")?.getAttribute("aria-label") ||
      drawn?.querySelector("[aria-label]")?.getAttribute("aria-label");
    expect(said).toBeTruthy();
  });
});
