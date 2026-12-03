import type { DeviceType, MediaStatus } from "@pingo/shared-types";
import type { BubbleMessage } from "@/shared/components/chat/bubbleKind";
import type { BubbleQuoteData } from "@/shared/components/chat/BubbleQuote";

/** One specimen of the bubble gallery: a message as the API returns it, plus
 *  what the caller adds. Demo copy is literal pt-BR, like the rest of the
 *  styleguide. */
export interface BubbleSample {
  id: string;
  /** What the specimen shows, under it. */
  caption: string;
  message: BubbleMessage;
  /** The chat's device type: Instagram's heart is a text "❤️" there. */
  channel?: DeviceType;
  isFirst?: boolean;
  showAuthor?: boolean;
  quote?: BubbleQuoteData;
  /** The file's address and where the API has it. */
  mediaSrc?: string;
  mediaStatus?: MediaStatus;
  errorText?: string;
  canRetry?: boolean;
}

const AT = "2026-03-12T14:05:00.000Z";

/** An address the dev server answers with a page, not a picture: the bubble
 *  shows how it reacts to a file that does not load. */
const BROKEN_SRC = "/dev/styleguide/missing-file.jpg";

function message(overrides: Partial<BubbleMessage>): BubbleMessage {
  return {
    type: "text",
    content: { text: "" },
    fromMe: false,
    status: null,
    sentAt: AT,
    editedAt: null,
    deletedAt: null,
    deletedScope: null,
    reactions: [],
    error: null,
    senderName: null,
    ...overrides,
  };
}

const POST = {
  mediaId: "1790",
  permalink: "https://www.instagram.com/p/demo/",
  username: "ana.pilates",
  productType: "FEED",
  title: "Primeira aula de pilates na Cuidda",
};

export const BUBBLE_SAMPLES: BubbleSample[] = [
  {
    id: "text-in",
    caption: "texto · recebido",
    isFirst: true,
    message: message({ content: { text: "Oi! Vocês abrem no sábado?" } }),
  },
  {
    id: "text-out-read",
    caption: "texto · enviado · lida",
    isFirst: true,
    message: message({
      fromMe: true,
      status: "READ",
      content: { text: "Abrimos sim, das 8h às 12h. Quer agendar um horário?" },
    }),
  },
  {
    id: "pending",
    caption: "pendente (relógio)",
    message: message({
      fromMe: true,
      status: "PENDING",
      content: { text: "Enviando…" },
    }),
  },
  {
    id: "sent",
    caption: "enviada (um tique)",
    message: message({
      fromMe: true,
      status: "SERVER_ACK",
      content: { text: "Chegou no WhatsApp" },
    }),
  },
  {
    id: "delivered",
    caption: "entregue (dois tiques)",
    message: message({
      fromMe: true,
      status: "DELIVERY_ACK",
      content: { text: "Chegou no celular" },
    }),
  },
  {
    id: "failed",
    caption: "erro de envio",
    errorText: "fora da janela de 24 h",
    canRetry: true,
    message: message({
      fromMe: true,
      status: "FAILED",
      content: { text: "Seu horário está confirmado." },
      error: {
        reason: "window_closed",
        code: 131047,
        details: null,
        action: "choose_template",
      },
    }),
  },
  {
    id: "edited",
    caption: "editada",
    message: message({ content: { text: "Pode ser às 10h30?" }, editedAt: AT }),
  },
  {
    id: "quote-them",
    caption: "resposta a uma mensagem nossa",
    quote: {
      text: "Abrimos sim, das 8h às 12h. Quer agendar um horário?",
      fromMe: true,
    },
    message: message({ content: { text: "Quero! Às 10h tem vaga?" } }),
  },
  {
    id: "quote-me",
    caption: "resposta a uma mensagem deles",
    quote: {
      author: "Ana Souza",
      text: "Quero! Às 10h tem vaga?",
      fromMe: false,
    },
    message: message({
      fromMe: true,
      status: "READ",
      content: { text: "Tem sim, já reservei." },
    }),
  },
  {
    id: "quote-missing",
    caption: "resposta a uma mensagem não carregada (sem ir até ela)",
    quote: { text: "Mensagem anterior não carregada", fromMe: false },
    message: message({ content: { text: "Pode ser amanhã então." } }),
  },
  {
    id: "group",
    caption: "grupo · autor",
    isFirst: true,
    showAuthor: true,
    message: message({
      senderName: "Bruno Lima",
      content: { text: "Eu também vou!" },
    }),
  },
  {
    id: "reaction",
    caption: "reação no balão",
    message: message({
      fromMe: true,
      status: "READ",
      content: { text: "Te espero lá 🙂" },
      reactions: [
        { emoji: "❤️", fromMe: false, senderName: "Ana Souza", reactedAt: AT },
        { emoji: "❤️", fromMe: false, senderName: "Bruno Lima", reactedAt: AT },
        { emoji: "👍", fromMe: false, senderName: "Carla Dias", reactedAt: AT },
      ],
    }),
  },
  {
    id: "image",
    caption: "imagem com legenda",
    message: message({
      type: "image",
      content: {
        text: "Olha o espaço novo",
        media: { mimeType: "image/jpeg", width: 1080, height: 720 },
      },
    }),
  },
  {
    id: "image-tall",
    caption: "imagem vertical · caixa pela proporção (limite de altura)",
    message: message({
      type: "image",
      fromMe: true,
      status: "READ",
      content: { media: { mimeType: "image/jpeg", width: 720, height: 1280 } },
    }),
  },
  {
    id: "image-preparing",
    caption: "mídia sendo guardada (aguarda o aviso ao vivo)",
    mediaSrc: BROKEN_SRC,
    mediaStatus: "pending",
    message: message({
      type: "image",
      content: { media: { mimeType: "image/jpeg", width: 1080, height: 1080 } },
    }),
  },
  {
    id: "image-failed",
    caption: "mídia que não carregou · tentar de novo",
    mediaSrc: BROKEN_SRC,
    mediaStatus: "stored",
    message: message({
      type: "image",
      content: { media: { mimeType: "image/jpeg" } },
    }),
  },
  {
    id: "image-unavailable",
    caption: "mídia indisponível (o canal não tem mais)",
    mediaStatus: "unavailable",
    message: message({
      type: "image",
      content: { text: "Foto da fachada", media: { mimeType: "image/jpeg" } },
    }),
  },
  {
    id: "video",
    caption: "vídeo",
    message: message({
      type: "video",
      fromMe: true,
      status: "DELIVERY_ACK",
      content: { media: { mimeType: "video/mp4", seconds: 42 } },
    }),
  },
  {
    id: "gif",
    caption: "GIF (vídeo em loop, sem som)",
    message: message({
      type: "video",
      content: { media: { mimeType: "video/mp4", gif: true, seconds: 3 } },
    }),
  },
  {
    id: "sticker",
    caption: "figurinha",
    message: message({
      type: "sticker",
      content: { media: { mimeType: "image/webp", animated: true } },
    }),
  },
  {
    id: "heart",
    caption: "coração (Instagram)",
    channel: "INSTAGRAM",
    message: message({
      fromMe: true,
      status: "READ",
      content: { text: "\u2764\ufe0f" },
    }),
  },
  {
    id: "voice",
    caption: "mensagem de voz",
    message: message({
      type: "audio",
      content: { media: { mimeType: "audio/ogg", voice: true, seconds: 14 } },
    }),
  },
  {
    id: "audio",
    caption: "arquivo de áudio",
    message: message({
      type: "audio",
      fromMe: true,
      status: "READ",
      content: {
        media: { mimeType: "audio/mpeg", fileName: "jingle.mp3", seconds: 75 },
      },
    }),
  },
  {
    id: "audio-unavailable",
    caption: "áudio indisponível",
    mediaStatus: "unavailable",
    message: message({
      type: "audio",
      content: { media: { mimeType: "audio/ogg", voice: true, seconds: 8 } },
    }),
  },
  {
    id: "document",
    caption: "documento",
    message: message({
      type: "document",
      content: {
        text: "Segue o contrato",
        media: {
          mimeType: "application/pdf",
          fileName: "contrato-2026.pdf",
          sizeBytes: 248_000,
        },
      },
    }),
  },
  {
    id: "document-unavailable",
    caption: "documento indisponível",
    mediaStatus: "unavailable",
    message: message({
      type: "document",
      content: {
        media: { mimeType: "application/pdf", fileName: "boleto-marco.pdf" },
      },
    }),
  },
  {
    id: "sticker-unavailable",
    caption: "figurinha indisponível",
    mediaStatus: "unavailable",
    message: message({
      type: "sticker",
      content: { media: { mimeType: "image/webp" } },
    }),
  },
  {
    id: "location",
    caption: "localização",
    message: message({
      type: "location",
      content: {
        location: {
          latitude: -23.5613,
          longitude: -46.6565,
          name: "Cuidda Pilates",
          address: "Av. Paulista, 1000",
        },
      },
    }),
  },
  {
    id: "contacts",
    caption: "contatos",
    message: message({
      type: "contact",
      fromMe: true,
      status: "DELIVERY_ACK",
      content: {
        contacts: [
          { name: "Carla Dias", phones: ["5511988887777"] },
          {
            name: "Recepção",
            vcard:
              "BEGIN:VCARD\nVERSION:3.0\nFN:Recepção\nTEL;type=WORK;waid=551133334444:+55 11 3333-4444\nEND:VCARD",
          },
        ],
      },
    }),
  },
  {
    id: "template",
    caption: "modelo (template)",
    message: message({
      type: "template",
      fromMe: true,
      status: "READ",
      content: {
        text: "Olá Ana, sua aula de amanhã às 10h está confirmada.",
        template: {
          name: "lembrete_aula",
          header: "Lembrete",
          footer: "Cuidda Pilates",
          buttons: ["Confirmar", "Remarcar"],
        },
      },
    }),
  },
  {
    id: "buttons",
    caption: "botões",
    message: message({
      type: "interactive",
      fromMe: true,
      status: "DELIVERY_ACK",
      content: {
        text: "Como prefere ser atendida?",
        interactive: {
          kind: "buttons",
          buttons: [
            { id: "1", title: "Presencial" },
            { id: "2", title: "Online" },
          ],
        },
      },
    }),
  },
  {
    id: "list",
    caption: "lista (o botão mostra as opções)",
    message: message({
      type: "interactive",
      fromMe: true,
      status: "DELIVERY_ACK",
      content: {
        text: "Escolha um horário disponível.",
        interactive: {
          kind: "list",
          header: "Agenda",
          footer: "Horários de sábado",
          list: {
            button: "Ver horários",
            sections: [
              {
                title: "Manhã",
                rows: [
                  { id: "8", title: "8h", description: "Turma iniciante" },
                  { id: "10", title: "10h" },
                ],
              },
            ],
          },
        },
      },
    }),
  },
  {
    id: "cta-url",
    caption: "botão de link (cta_url)",
    message: message({
      type: "interactive",
      fromMe: true,
      status: "READ",
      content: {
        text: "Veja a agenda completa no site.",
        interactive: {
          kind: "cta_url",
          buttons: [
            { title: "Abrir agenda", url: "https://example.com/agenda" },
          ],
        },
      },
    }),
  },
  {
    id: "reply",
    caption: "escolha da pessoa (resposta a botão)",
    message: message({
      type: "interactive",
      content: { reply: { kind: "button", id: "1", title: "Presencial" } },
    }),
  },
  {
    id: "deleted",
    caption: "apagada para todos",
    message: message({
      deletedAt: AT,
      deletedScope: "everyone",
      content: null,
    }),
  },
  {
    id: "deleted-me",
    caption: "apagada só no Pingo",
    message: message({
      fromMe: true,
      deletedAt: AT,
      deletedScope: "me",
      content: null,
    }),
  },
  {
    id: "unsupported",
    caption: "não suportada",
    message: message({
      type: "unsupported",
      content: { unsupported: { kind: "poll" } },
    }),
  },
  {
    id: "system",
    caption: "aviso do sistema",
    message: message({
      type: "system",
      content: { text: "As mensagens são protegidas com criptografia." },
    }),
  },
  {
    id: "ig-comment",
    caption: "Instagram · comentário",
    message: message({
      type: "comment",
      content: {
        text: "Que lindo! Quanto custa a aula?",
        instagram: { post: { ...POST, kind: "COMMENT" } },
      },
    }),
  },
  {
    id: "ig-mention",
    caption: "Instagram · menção",
    message: message({
      type: "mention",
      content: {
        text: "@cuidda melhor estúdio!",
        instagram: { post: { ...POST, kind: "MENTION" } },
      },
    }),
  },
  {
    id: "ig-story-reply",
    caption: "Instagram · resposta ao story",
    isFirst: true,
    message: message({
      content: {
        text: "Marquei vocês no meu story, amei a aula de hoje!",
        instagram: {
          context: "story_reply",
          post: { ...POST, productType: "STORY" },
        },
      },
    }),
  },
  {
    id: "ig-story-mention",
    caption: "Instagram · menção no story",
    message: message({
      content: {
        instagram: {
          context: "story_mention",
          post: { ...POST, productType: "STORY" },
        },
      },
    }),
  },
  {
    id: "ig-share",
    caption: "Instagram · compartilhamento",
    message: message({
      type: "share",
      content: {
        text: "Olha esse reel",
        instagram: {
          context: "share",
          post: { ...POST, productType: "REELS" },
        },
      },
    }),
  },
  {
    id: "ig-quote",
    caption: "Instagram · resposta (acima do balão)",
    channel: "INSTAGRAM",
    quote: {
      text: "Tem horário no sábado?",
      fromMe: false,
      label: "Você respondeu a Ana",
    },
    message: message({
      fromMe: true,
      status: "READ",
      content: { text: "Tem sim, às 9h." },
    }),
  },
];
