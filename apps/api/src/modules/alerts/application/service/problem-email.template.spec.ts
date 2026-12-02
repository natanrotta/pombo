import { PROBLEM_KINDS } from "@modules/alerts/domain/value-object/problem";
import {
  makeDevice,
  makeInstagramDevice,
  makeOfficialDevice,
} from "@modules/devices/test/device.factory";
import {
  renderProblemEmail,
  type ProblemEmailVars,
} from "./problem-email.template";

const render = (overrides: Partial<ProblemEmailVars> = {}) =>
  renderProblemEmail({
    kind: "banned",
    openedAt: new Date("2026-01-20T15:30:00Z"),
    resolvedAt: null,
    device: makeDevice({
      id: "d1",
      name: "Atendimento",
      identifier: "5511999991234",
      statusReason: "banned",
      statusCode: 403,
    }).toJSON(),
    queue: null,
    frontendUrl: "https://app.example.com",
    ...overrides,
  });

describe("renderProblemEmail", () => {
  it.each(PROBLEM_KINDS)("%s says what happened and what to do", (kind) => {
    const { subject, html, text } = render({ kind });
    expect(subject).toMatch(/^\[Pingo\] .+: Atendimento$/);
    expect(html).toContain("O que fazer:");
    expect(text).toContain("O que fazer:");
    expect(text).toContain("https://app.example.com/devices/d1");
    expect(`${html}${text}`).not.toContain("undefined");
  });

  it("says which queue it is about", () => {
    const { subject, text } = render({
      kind: "dead_letters",
      device: null,
      queue: "webhook-delivery",
    });
    expect(subject).toBe(
      "[Pingo] Há trabalho que não foi processado: webhook-delivery",
    );
    expect(text).toContain("Fila: webhook-delivery");
  });

  it.each([
    ["official_blocked", makeOfficialDevice().toJSON(), "A Meta voltou"],
    [
      "instagram_blocked",
      makeInstagramDevice().toJSON(),
      "esta conta do Instagram",
    ],
    ["queue_stalled", null, "As filas voltaram"],
    ["connector_down", null, "O serviço voltou"],
  ] as const)("the end of %s has its own text", (kind, device, expected) => {
    const { text } = render({ kind, device, resolvedAt: new Date() });
    expect(text).toContain(expected);
  });

  it("names an Instagram account by its username", () => {
    const { text } = render({
      kind: "instagram_credentials",
      device: makeInstagramDevice({
        name: "Atendimento",
        username: "cuidda.demo",
      }).toJSON(),
    });
    expect(text).toContain("Conta: @cuidda.demo");
    expect(text).not.toContain("Número");
  });

  it("shows the details, in Brazilian time, without the whole number", () => {
    const { html, text } = render();
    for (const body of [html, text]) {
      expect(body).toContain("final 1234");
      expect(body).toContain("20/01/2026, 12:30");
      expect(body).toContain("banned · 403");
      expect(body).not.toContain("5511999991234");
    }
  });

  it("says when a temporary ban and a pause end", () => {
    const end = new Date("2026-01-21T15:00:00Z");
    const device = makeDevice({
      resumeAt: end,
      outreachPausedUntil: end,
    }).toJSON();
    for (const kind of ["temp_banned", "outreach_paused"] as const) {
      expect(render({ kind, device }).text).toContain(
        "Termina em: 21/01/2026, 12:00",
      );
    }
    expect(render({ kind: "disconnected", device }).text).not.toContain(
      "Termina em",
    );
  });

  it("tells the end, with nothing left to do about the problem", () => {
    const { subject, text } = render({
      kind: "disconnected",
      resolvedAt: new Date("2026-01-20T16:00:00Z"),
    });
    expect(subject).toBe(
      "[Pingo] Resolvido: O número está desconectado: Atendimento",
    );
    expect(text).toContain("Terminou em: 20/01/2026, 13:00");
    expect(text).not.toContain("O que fazer:");
    expect(text).not.toContain("Motivo técnico");
  });

  it("a problem of the service has no device", () => {
    const { subject, text } = render({ kind: "connector_down", device: null });
    expect(subject).toBe("[Pingo] O conector do WhatsApp está fora do ar");
    expect(text).toContain("Abrir o Pingo: https://app.example.com/devices");
    expect(text).not.toContain("Dispositivo:");
  });

  it("a device's name is neither markup nor a new header line", () => {
    const device = makeDevice({
      name: "<img src=x>\r\nBcc: a@b.c",
    }).toJSON();
    const { subject, html } = render({ device });
    expect(subject).not.toMatch(/[\r\n]/);
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&lt;img src=x&gt;");
  });
});
