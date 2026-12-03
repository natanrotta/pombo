import type { DeviceType } from "./devices.js";
import type {
  MessageDeletedScope,
  StoredContent,
  StoredMessageType,
} from "./conversations.js";

/** One message of each kind the chat can show, for the Style guide, the local
 *  seed and the tests. Nothing here is real data. */
export interface SampleMessage {
  /** Short and unique: names the case in a test or in the Style guide. */
  key: string;
  /** The channels where it can happen. */
  channels: readonly DeviceType[];
  type: StoredMessageType;
  fromMe: boolean;
  content: StoredContent;
  deletedScope?: MessageDeletedScope;
}

const ALL: readonly DeviceType[] = [
  "WHATSAPP",
  "WHATSAPP_OFFICIAL",
  "INSTAGRAM",
];
const WHATSAPP: readonly DeviceType[] = ["WHATSAPP", "WHATSAPP_OFFICIAL"];

export const SAMPLE_MESSAGES: readonly SampleMessage[] = [
  {
    key: "text",
    channels: ALL,
    type: "text",
    fromMe: false,
    content: { text: "Oi! Vocês abrem no sábado?" },
  },
  {
    key: "text-long",
    channels: ALL,
    type: "text",
    fromMe: true,
    content: {
      text: "Abrimos sim, das 9h às 13h. Se quiser, já deixo o seu horário reservado: é só me dizer o dia e o serviço.",
    },
  },
  {
    key: "image",
    channels: ALL,
    type: "image",
    fromMe: false,
    content: {
      text: "Essa é a peça",
      media: { mimeType: "image/jpeg", width: 1080, height: 1350 },
    },
  },
  {
    key: "gif",
    channels: ALL,
    type: "video",
    fromMe: false,
    content: {
      media: { mimeType: "video/mp4", gif: true, width: 480, height: 270 },
    },
  },
  {
    key: "video",
    channels: ALL,
    type: "video",
    fromMe: true,
    content: {
      text: "Como fica montado",
      media: { mimeType: "video/mp4", seconds: 42, width: 720, height: 1280 },
    },
  },
  {
    key: "voice",
    channels: ALL,
    type: "audio",
    fromMe: false,
    content: {
      media: { mimeType: "audio/ogg; codecs=opus", seconds: 17, voice: true },
    },
  },
  {
    key: "audio-file",
    channels: ALL,
    type: "audio",
    fromMe: true,
    content: {
      media: { mimeType: "audio/mpeg", fileName: "recado.mp3", seconds: 63 },
    },
  },
  {
    key: "document",
    channels: ALL,
    type: "document",
    fromMe: true,
    content: {
      text: "Segue o orçamento",
      media: {
        mimeType: "application/pdf",
        fileName: "orcamento-2026.pdf",
        sizeBytes: 182_400,
      },
    },
  },
  {
    key: "sticker",
    channels: ALL,
    type: "sticker",
    fromMe: false,
    content: { media: { mimeType: "image/webp", width: 512, height: 512 } },
  },
  {
    key: "sticker-animated",
    channels: WHATSAPP,
    type: "sticker",
    fromMe: false,
    content: {
      media: {
        mimeType: "image/webp",
        animated: true,
        width: 512,
        height: 512,
      },
    },
  },
  {
    key: "location",
    channels: WHATSAPP,
    type: "location",
    fromMe: false,
    content: {
      location: {
        latitude: -23.5614,
        longitude: -46.6559,
        name: "Av. Paulista, 1000",
        address: "São Paulo, SP",
      },
    },
  },
  {
    key: "contacts",
    channels: WHATSAPP,
    type: "contact",
    fromMe: false,
    content: {
      contacts: [
        { name: "Bia Souza", phones: ["5511988887777"] },
        { name: "Caio Lima", phones: ["5521977776666"] },
      ],
    },
  },
  {
    key: "buttons",
    channels: ["WHATSAPP_OFFICIAL", "INSTAGRAM"],
    type: "interactive",
    fromMe: true,
    content: {
      text: "Posso confirmar o seu horário de sábado às 10h?",
      interactive: {
        kind: "buttons",
        footer: "Responda com um toque",
        buttons: [
          { id: "yes", title: "Confirmar" },
          { id: "change", title: "Mudar horário" },
        ],
      },
    },
  },
  {
    key: "cta-url",
    channels: ["WHATSAPP_OFFICIAL"],
    type: "interactive",
    fromMe: true,
    content: {
      text: "O seu pedido saiu para entrega.",
      interactive: {
        kind: "cta_url",
        buttons: [{ title: "Acompanhar", url: "https://example.com/pedido" }],
      },
    },
  },
  {
    key: "list",
    channels: ["WHATSAPP_OFFICIAL"],
    type: "interactive",
    fromMe: true,
    content: {
      text: "Qual serviço você quer agendar?",
      interactive: {
        kind: "list",
        list: {
          button: "Ver serviços",
          sections: [
            {
              title: "Cabelo",
              rows: [
                { id: "cut", title: "Corte", description: "40 min" },
                { id: "color", title: "Coloração", description: "2 h" },
              ],
            },
          ],
        },
      },
    },
  },
  {
    key: "reply-button",
    channels: ALL,
    type: "interactive",
    fromMe: false,
    content: {
      text: "Confirmar",
      reply: { kind: "button", id: "yes", title: "Confirmar" },
    },
  },
  {
    key: "reply-list",
    channels: ["WHATSAPP_OFFICIAL"],
    type: "interactive",
    fromMe: false,
    content: {
      text: "Corte",
      reply: { kind: "list", id: "cut", title: "Corte" },
    },
  },
  {
    key: "template",
    channels: ["WHATSAPP_OFFICIAL"],
    type: "template",
    fromMe: true,
    content: {
      text: "Olá, Ana! Seu horário está confirmado para 12/12 às 10h.",
      template: {
        name: "confirmacao_horario",
        header: "Horário confirmado",
        footer: "Pingo",
        buttons: ["Remarcar"],
      },
    },
  },
  {
    key: "quote",
    channels: ALL,
    type: "text",
    fromMe: true,
    content: { text: "Combinado!", quotedWaMessageId: "SAMPLE-text" },
  },
  {
    key: "ad-referral",
    channels: ["WHATSAPP_OFFICIAL"],
    type: "text",
    fromMe: false,
    content: {
      text: "Oi! Vi o anúncio do corte, ainda vale?",
      referral: {
        sourceType: "ad",
        sourceId: "120000000000000000",
        sourceUrl: "https://example.com/anuncio",
        headline: "Corte com 20% de desconto",
        body: "Só nesta semana",
        mediaType: "image",
      },
    },
  },
  {
    key: "comment",
    channels: ["INSTAGRAM"],
    type: "comment",
    fromMe: false,
    content: {
      text: "Que lindo! Tem em azul?",
      instagram: { post: { mediaId: "17900000000000000" } },
    },
  },
  {
    key: "mention",
    channels: ["INSTAGRAM"],
    type: "mention",
    fromMe: false,
    content: { media: {}, instagram: { context: "story_mention" } },
  },
  {
    key: "unsupported",
    channels: ALL,
    type: "unsupported",
    fromMe: false,
    content: { unsupported: { kind: "poll" } },
  },
  {
    key: "deleted-everyone",
    channels: ALL,
    type: "text",
    fromMe: false,
    content: {},
    deletedScope: "everyone",
  },
  {
    key: "deleted-me",
    channels: ALL,
    type: "text",
    fromMe: false,
    content: {},
    deletedScope: "me",
  },
];
