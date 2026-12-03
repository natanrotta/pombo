import { Readable, Writable } from "node:stream";
import type { Request, Response } from "express";
import { readUpload, streamDownload } from "./file-transfer";

/** A response that can be written to. */
class FakeResponse extends Writable {
  statusCode = 0;
  headers: Record<string, string> = {};
  readonly chunks: Buffer[] = [];

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  set(headers: Record<string, string>): this {
    this.headers = headers;
    return this;
  }

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.chunks.push(chunk);
    done();
  }
}

const named = (header: string | undefined) =>
  readUpload({
    header: (name: string) =>
      ({ "x-file-name": header, "content-length": "10" })[name.toLowerCase()],
  } as unknown as Request).fileName;

describe("readUpload", () => {
  it("decodes the name the client gave", () => {
    expect(named(encodeURIComponent("relatório 1.pdf"))).toBe(
      "relatório 1.pdf",
    );
  });

  it.each([
    ["a NUL", "a%00b.pdf", "ab.pdf"],
    ["a right-to-left override", "invoice-%E2%80%AEfdp.exe", "invoice-fdp.exe"],
    ["a path", "..%2F..%2Fetc%5Cpasswd", "....etcpasswd"],
    ["a line break", "a%0D%0Ab.pdf", "ab.pdf"],
  ])("drops %s", (_, header, expected) => {
    expect(named(header)).toBe(expected);
  });

  it("names a file that has no name left", () => {
    expect(named(undefined)).toBe("file");
    expect(named("%E2%80%AE%00")).toBe("file");
  });

  it("refuses a name that is not URL-encoded", () => {
    expect(() => named("%E0%A4%A")).toThrow("must be URL-encoded");
  });
});

describe("streamDownload", () => {
  const download = async (
    body: Readable,
    fileName: string | null,
    options?: { maxAgeSeconds?: number },
  ): Promise<FakeResponse> => {
    const res = new FakeResponse();
    await streamDownload(
      res as unknown as Response,
      { body, fileName },
      options,
    );
    return res;
  };

  it("is always a download, whatever the file claims to be", async () => {
    const name = 'página".html\r\nX-Other: 1';
    const res = await download(Readable.from([Buffer.from("<html>")]), name);

    expect(res.statusCode).toBe(200);
    expect(res.headers).toEqual({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''p%C3%A1gina%22.html%0D%0AX-Other%3A%201`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    expect(Buffer.concat(res.chunks).toString()).toBe("<html>");
    expect(res.writableFinished).toBe(true);
  });

  it("has a name even when the file has none", async () => {
    const res = await download(Readable.from([]), null);
    expect(res.headers["Content-Disposition"]).toBe(
      "attachment; filename*=UTF-8''media",
    );
  });

  it("lets a picture stay in the browser only when asked", async () => {
    const res = await download(Readable.from([]), "a.png", {
      maxAgeSeconds: 60,
    });
    expect(res.headers["Cache-Control"]).toBe("private, max-age=60");
  });

  it("cuts the connection when the file stops halfway", async () => {
    const body = Readable.from(
      (async function* () {
        yield Buffer.from("half");
        throw new Error("Meta stopped");
      })(),
    );
    const res = await download(body, "a.png");
    expect(res.destroyed).toBe(true);
    expect(res.writableFinished).toBe(false);
  });

  it("stops the download when the person leaves", async () => {
    const body = new Readable({ read() {} });
    const res = new FakeResponse();
    const done = streamDownload(res as unknown as Response, {
      body,
      fileName: null,
    });
    body.push("half");
    await vi.waitFor(() => expect(res.chunks).toHaveLength(1));
    res.destroy();
    await done;
    expect(body.destroyed).toBe(true);
  });
});
