import type { DeviceResponseDTO } from "@pingo/shared-types";
import type { ProblemKind } from "@modules/alerts/domain/value-object/problem";
import {
  EMAIL_PALETTE,
  renderEmailButton,
  renderPingoEmailLayout,
} from "@shared/util/email/email-layout";
import { escapeHtml } from "@shared/util/html";

/** Only in pt-BR: it is an internal e-mail, for who operates this Pingo. */
const COPY: Record<
  ProblemKind,
  { title: string; what: string; action: string }
> = {
  banned: {
    title: "O WhatsApp baniu este número",
    what: "O número não envia nem recebe mensagens. O Pingo parou e não vai tentar reconectar.",
    action:
      "Abra o WhatsApp no celular e peça uma análise. Só clique em Conectar depois que o número for liberado. Antes disso, reveja o que estava sendo enviado.",
  },
  temp_banned: {
    title: "Bloqueio temporário do WhatsApp",
    what: "O número está fora do ar. O Pingo espera o fim do bloqueio e volta sozinho.",
    action:
      "Não tente conectar antes, porque insistir pode aumentar o bloqueio. Reveja o que estava sendo enviado e pause os agentes desse número.",
  },
  logged_out: {
    title: "O número foi desvinculado",
    what: "O pareamento não vale mais, então o número não envia nem recebe mensagens.",
    action:
      "Veja no celular se a conta está normal. Se estiver, clique em Conectar e pareie de novo.",
  },
  replaced: {
    title: "A sessão foi aberta em outro lugar",
    what: "O Pingo parou para não disputar a conexão, porque essa disputa pode causar um ban.",
    action:
      "Encontre e feche a outra sessão (outro Pingo ou outro conector). Só depois clique em Conectar.",
  },
  client_outdated: {
    title: "O conector precisa ser atualizado",
    what: "O WhatsApp recusou a versão atual do conector. O pareamento foi mantido.",
    action:
      "Atualize o whatsmeow, troque o conector e clique em Conectar. O passo a passo está no RUNBOOK.",
  },
  needs_operator: {
    title: "O Pingo parou de reconectar",
    what: "O WhatsApp repetiu um erro desconhecido, e continuar tentando seria arriscado.",
    action:
      "Veja o histórico de conexão e os logs do conector antes de clicar em Conectar.",
  },
  unstable: {
    title: "A conexão está instável",
    what: "O número caiu e voltou muitas vezes. O Pingo fez uma pausa de cerca de 30 minutos para protegê-lo e depois volta sozinho.",
    action:
      "Verifique a rede e o servidor. Não reinicie o conector nem clique em Conectar: isso interrompe a pausa.",
  },
  disconnected: {
    title: "O número está desconectado",
    what: "A conexão caiu e ainda não voltou. O Pingo continua tentando sozinho, com intervalos seguros.",
    action:
      "Verifique a internet do servidor e o celular do número. Não fique clicando em Conectar. As mensagens esperam na fila até o prazo delas.",
  },
  phone_silent: {
    title: "O celular está sem aparecer",
    what: "O número ainda funciona. Mas, depois de cerca de 14 dias sem o celular, o WhatsApp desvincula o Pingo.",
    action:
      "Abra o WhatsApp no celular deste número, com internet, e deixe-o sincronizar.",
  },
  outreach_paused: {
    title: "O WhatsApp restringiu novos contatos",
    what: "O WhatsApp recusou uma mensagem para alguém que nunca escreveu. Isso pode vir antes de um ban. O Pingo pausou os novos contatos, e as respostas continuam normais.",
    action:
      "Reveja as mensagens para novos contatos e quem as está enviando. Não use outro número para continuar esses envios.",
  },
  official_credentials: {
    title: "O token da Meta não funciona mais",
    what: "A Meta recusou o token da API oficial, porque ele expirou, foi revogado ou perdeu permissões. O número não envia mensagens.",
    action:
      'Abra o dispositivo e, em Credenciais, clique em "Entrar de novo com a Meta" com a mesma conta que o conectou. Também vale colar um token novo.',
  },
  official_blocked: {
    title: "A Meta bloqueou os envios deste número",
    what: "A API oficial não deixa este número enviar mensagens. Depois de resolver na Meta, clique em Verificar agora na página do dispositivo.",
    action:
      "Abra o WhatsApp Manager e veja o estado da conta, do número e da forma de pagamento.",
  },
  official_quality: {
    title: "A qualidade do número está baixa",
    what: "Muitas pessoas bloquearam ou denunciaram as mensagens deste número. A Meta pode reduzir o limite de envios.",
    action:
      "Reveja os modelos enviados e quem os recebe. O WhatsApp Manager mostra os motivos.",
  },
  instagram_credentials: {
    title: "O token do Instagram não funciona mais",
    what: "A Meta recusou o token desta conta do Instagram, porque ele expirou, foi revogado ou perdeu permissões. A conta não recebe nem envia mensagens.",
    action:
      "Gere um novo token no aplicativo do Pingo, no console da Meta, e atualize-o na tela do dispositivo.",
  },
  instagram_blocked: {
    title: "O Instagram bloqueou as mensagens desta conta",
    what: "A Meta não deixa esta conta usar as mensagens pela API. Isso também acontece quando o acesso às mensagens está desligado no Instagram.",
    action:
      'No app do Instagram, em Configurações > Mensagens > Ferramentas conectadas, ligue "Permitir acesso às mensagens". Depois, veja o estado da conta no console da Meta.',
  },
  token_expiring: {
    title: "O token da Meta está perto de vencer",
    what: "O Pingo não conseguiu renovar este token com a Meta. Quando ele vencer, o dispositivo para de enviar e de receber mensagens.",
    action:
      'Abra o dispositivo e troque o token em Credenciais. Um número da API oficial tem o botão "Entrar de novo com a Meta", para a mesma conta que o conectou; uma conta do Instagram recebe um token novo colado.',
  },
  queue_down: {
    title: "O Redis das filas está fora do ar",
    what: "O Pingo não consegue usar as filas. Nada se perde, porque o trabalho está no banco, mas ele só volta a andar quando o Redis voltar.",
    action:
      "Verifique o Redis das filas, o espaço e a memória dele, e a rede até ele.",
  },
  queue_stalled: {
    title: "Uma fila está parada",
    what: "Nenhum worker está processando esta fila, ou ela está acumulando há mais de 5 minutos.",
    action:
      "Veja se o container do worker está no ar e os logs dele. Se ele estiver bem, aumente a concorrência da fila em QUEUE_CONCURRENCY.",
  },
  dead_letters: {
    title: "Há trabalho que não foi processado",
    what: "Esta fila tem itens que esgotaram todas as tentativas. Eles estão guardados, esperando uma decisão.",
    action:
      "Rode `make dlq-list` para ver os erros. Corrija a causa e rode `make dlq-redrive`. Este aviso se repete uma vez por dia enquanto houver itens.",
  },
  connector_down: {
    title: "O conector do WhatsApp está fora do ar",
    what: "A API não consegue usar o conector. Sem ele, nenhum número fica conectado.",
    action:
      "Veja os logs do conector. Se ele estiver no ar, confira se CONNECTOR_URL está certo e se CONNECTOR_TOKEN é igual na API e no conector.",
  },
  database_down: {
    title: "O banco de dados está fora do ar",
    what: "A API não consegue ler o banco. Sem ele, o conector para, para proteger as sessões, e nenhum número fica conectado.",
    action:
      "Verifique se o Postgres está rodando e a rede até ele. Quando ele voltar, confira se o conector também voltou.",
  },
};

/** The end of a problem, and what is worth checking after it. */
const RESOLVED = {
  device:
    "O número está conectado de novo. Veja em Aprovações se algum envio falhou ou ficou sem confirmação.",
  official: "A Meta voltou a aceitar os envios deste número.",
  instagram: "A Meta voltou a aceitar esta conta do Instagram.",
  service: "O serviço voltou a responder. Confira se os números reconectaram.",
  queue: "As filas voltaram ao normal, e o que esperava já está andando.",
};

function resolvedText({ kind, device }: ProblemEmailVars): string {
  if (device) {
    if (device.type === "INSTAGRAM") return RESOLVED.instagram;
    return device.type === "WHATSAPP" ? RESOLVED.device : RESOLVED.official;
  }
  return kind === "connector_down" || kind === "database_down"
    ? RESOLVED.service
    : RESOLVED.queue;
}

export interface ProblemEmailVars {
  kind: ProblemKind;
  openedAt: Date;
  /** Set when the e-mail is about the end of the problem. */
  resolvedAt: Date | null;
  /** Null for a problem of the whole service. */
  device: DeviceResponseDTO | null;
  /** The queue that the problem is about, if it is about one. */
  queue: string | null;
  /** Without a slash at the end. */
  frontendUrl: string;
}

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

/** A name is typed by somebody: in a subject it must stay on one line. */
const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

export function renderProblemEmail(vars: ProblemEmailVars): {
  subject: string;
  html: string;
  text: string;
} {
  const { kind, device, queue, resolvedAt, frontendUrl } = vars;
  const session = device?.type === "WHATSAPP" ? device : null;
  const copy = COPY[kind];
  const p = EMAIL_PALETTE;
  const name = device ? oneLine(device.name) : queue;
  const label = name ? `${copy.title}: ${name}` : copy.title;
  const subject = `[Pingo] ${resolvedAt ? "Resolvido: " : ""}${label}`;
  const headline = resolvedAt ? `Resolvido: ${copy.title}` : copy.title;
  const paragraphs = resolvedAt ? [resolvedText(vars)] : [copy.what];

  const until =
    kind === "temp_banned"
      ? session?.resumeAt
      : kind === "outreach_paused"
        ? session?.outreachPausedUntil
        : null;
  const expiresAt =
    kind === "token_expiring" && device && device.type !== "WHATSAPP"
      ? device.tokenExpiresAt
      : null;
  const details: [string, string][] = [
    ...(device
      ? ([
          ["Dispositivo", oneLine(device.name)],
          // The e-mail goes through another company: the last digits are enough
          // to know which number it is.
          ...(device.type === "INSTAGRAM"
            ? [["Conta", device.identifier]]
            : device.identifier
              ? [["Número", `final ${device.identifier.slice(-4)}`]]
              : []),
        ] as [string, string][])
      : []),
    ...(queue ? ([["Fila", queue]] as [string, string][]) : []),
    ["Começou em", dateTime.format(vars.openedAt)],
    ...(resolvedAt
      ? ([["Terminou em", dateTime.format(resolvedAt)]] as [string, string][])
      : []),
    ...(until && !resolvedAt
      ? ([["Termina em", dateTime.format(new Date(until))]] as [
          string,
          string,
        ][])
      : []),
    ...(expiresAt && !resolvedAt
      ? ([["Vence em", dateTime.format(new Date(expiresAt))]] as [
          string,
          string,
        ][])
      : []),
    ...(device?.statusReason && !resolvedAt
      ? ([
          [
            "Motivo técnico",
            [device.statusReason, session?.statusCode]
              .filter((value) => value !== null && value !== undefined)
              .join(" · "),
          ],
        ] as [string, string][])
      : []),
  ];
  const url = device
    ? `${frontendUrl}/devices/${device.id}`
    : `${frontendUrl}/devices`;
  const button = device ? "Abrir o dispositivo" : "Abrir o Pingo";

  const text = (value: string) =>
    `<p style="margin:16px 0 0 0;font-size:15px;line-height:1.6;color:${p.textBody};">${escapeHtml(value)}</p>`;
  const bodyHtml = `<h1 style="margin:0;font-size:22px;line-height:1.35;font-weight:600;color:${p.textStrong};letter-spacing:-0.015em;">
                  ${escapeHtml(headline)}
                </h1>
                ${paragraphs.map(text).join("\n                ")}
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;border-collapse:collapse;">
                  ${details
                    .map(
                      ([name, value]) =>
                        `<tr>
                    <td style="padding:8px 12px 8px 0;border-top:1px solid ${p.border};font-size:13px;color:${p.textMuted};white-space:nowrap;">${escapeHtml(name)}</td>
                    <td style="padding:8px 0;border-top:1px solid ${p.border};font-size:13px;color:${p.textStrong};word-break:break-word;">${escapeHtml(value)}</td>
                  </tr>`,
                    )
                    .join("\n                  ")}
                </table>
                ${
                  resolvedAt
                    ? ""
                    : `<p style="margin:20px 0 0 0;font-size:15px;line-height:1.6;color:${p.textBody};"><strong style="color:${p.textStrong};">O que fazer:</strong> ${escapeHtml(copy.action)}</p>`
                }
                <div style="margin:28px 0 0 0;">
                  ${renderEmailButton(url, button)}
                </div>`;

  const footer =
    "Aviso interno do Pingo, com horários de Brasília. Cada problema gera um e-mail, sem repetições enquanto ele continua.";
  const html = renderPingoEmailLayout({
    locale: "pt-BR",
    subject,
    previewText: paragraphs[0]!,
    brand: "Pingo",
    brandTagline: "Pingo · Seu gateway de mensagens",
    logoUrl: `${frontendUrl}/pingo-icon.svg`,
    bodyHtml,
    footerHtml: `<p style="margin:0;font-size:12px;line-height:1.5;color:${p.textMuted};">${footer}</p>`,
  });

  return {
    subject,
    html,
    text: [
      headline,
      "",
      ...paragraphs,
      "",
      ...details.map(([name, value]) => `${name}: ${value}`),
      "",
      ...(resolvedAt ? [] : [`O que fazer: ${copy.action}`, ""]),
      `${button}: ${url}`,
      "",
      footer,
    ].join("\n"),
  };
}
