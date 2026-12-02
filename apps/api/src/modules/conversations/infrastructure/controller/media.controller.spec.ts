import { Readable, Writable } from "node:stream";
import type { Request, Response } from "express";
import { MediaController } from "./media.controller";

const reader = vi.hoisted(() => ({ execute: vi.fn(), avatar: vi.fn() }));
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: () => reader },
}));

/** A response that collects what is written to it. */
function mockRes() {
  const chunks: Buffer[] = [];
  const res = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(Buffer.from(chunk));
      done();
    },
  }) as unknown as Response & { headers: Record<string, string> };
  res.headers = {};
  Object.assign(res, {
    status: vi.fn(() => res),
    set: vi.fn((name: string | Record<string, string>, value?: string) => {
      Object.assign(
        res.headers,
        typeof name === "string" ? { [name]: value } : name,
      );
      return res;
    }),
    redirect: vi.fn(() => res),
  });
  const body = () =>
    new Promise<string>((resolve) =>
      (res as unknown as Writable).on("finish", () =>
        resolve(Buffer.concat(chunks).toString()),
      ),
    );
  return { res, body };
}

const req = (params: Record<string, string>) =>
  ({
    params,
    auth: { accountId: "acc-1", userId: "u", language: "pt-BR" },
  }) as unknown as Request;

describe("MediaController", () => {
  const controller = new MediaController();

  beforeEach(() => vi.clearAllMocks());

  it("a stored file redirects to its short link, never cached", async () => {
    reader.execute.mockResolvedValue({ kind: "link", url: "https://s3/x" });
    const { res } = mockRes();
    await controller.read(req({ id: "m" }), res);
    expect(reader.execute).toHaveBeenCalledWith("acc-1", "m");
    expect(res.redirect).toHaveBeenCalledWith(302, "https://s3/x");
    expect(res.headers["Cache-Control"]).toBe("private, no-store");
  });

  it("an image read live is shown as itself", async () => {
    reader.execute.mockResolvedValue({
      kind: "file",
      body: Readable.from(["img"]),
      mimeType: "image/jpeg",
      fileName: "a.jpg",
    });
    const { res, body } = mockRes();
    await controller.read(req({ id: "m" }), res);
    expect(await body()).toBe("img");
    expect(res.headers["Content-Type"]).toBe("image/jpeg");
    expect(res.headers["Content-Disposition"]).toMatch(/^inline;/);
    expect(res.headers["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("a page read live is an opaque download", async () => {
    reader.execute.mockResolvedValue({
      kind: "file",
      body: Readable.from(["<script>"]),
      mimeType: "text/html",
      fileName: 'x".html\r\nSet-Cookie: a=b',
    });
    const { res } = mockRes();
    await controller.read(req({ id: "m" }), res);
    expect(res.headers["Content-Type"]).toBe("application/octet-stream");
    expect(res.headers["Content-Disposition"]).toMatch(
      /^attachment; filename\*=UTF-8''[^"\r\n]+$/,
    );
  });

  it("the photo of a chat is of the session's account", async () => {
    reader.avatar.mockResolvedValue({ kind: "link", url: "https://s3/p" });
    const { res } = mockRes();
    await controller.avatar(req({ chatId: "c" }), res);
    expect(reader.avatar).toHaveBeenCalledWith("acc-1", "c");
    expect(res.redirect).toHaveBeenCalledWith(302, "https://s3/p");
  });
});
