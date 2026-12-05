import { Readable } from "node:stream";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";

type Method = keyof IMetaCloudApi;
type Answer<M extends Method> = Awaited<ReturnType<IMetaCloudApi[M]>>;

/**
 * Meta for specs. By default everything works; `answer` scripts the next answers
 * of a method, and an error in them is raised. Every call is recorded.
 */
export class FakeMetaCloudApi implements IMetaCloudApi {
  readonly calls: { method: Method; args: unknown[] }[] = [];
  private readonly scripts = new Map<Method, unknown[]>();

  answer<M extends Method>(method: M, ...answers: (Answer<M> | Error)[]): void {
    this.scripts.set(method, [
      ...(this.scripts.get(method) ?? []),
      ...(answers as unknown[]),
    ]);
  }

  /** The arguments of each call to a method. */
  callsTo<M extends Method>(method: M): Parameters<IMetaCloudApi[M]>[] {
    return this.calls
      .filter((call) => call.method === method)
      .map((call) => call.args as Parameters<IMetaCloudApi[M]>);
  }

  inspectToken: IMetaCloudApi["inspectToken"] = (...args) =>
    this.reply("inspectToken", args, {
      isValid: true,
      appId: "app-1",
      expiresAt: null,
      scopes: ["whatsapp_business_management", "whatsapp_business_messaging"],
      targets: {},
    });

  exchangeLogin: IMetaCloudApi["exchangeLogin"] = (...args) =>
    this.reply("exchangeLogin", args, "long-lived-token-0123456789");

  extendToken: IMetaCloudApi["extendToken"] = (...args) =>
    this.reply("extendToken", args, "long-lived-token-0123456789");

  listGrantedAccounts: IMetaCloudApi["listGrantedAccounts"] = (...args) =>
    this.reply("listGrantedAccounts", args, []);

  listPhoneNumbers: IMetaCloudApi["listPhoneNumbers"] = (...args) =>
    this.reply("listPhoneNumbers", args, [
      {
        id: "200",
        displayPhoneNumber: "+55 11 99999-0000",
        verifiedName: "Loja",
        qualityRating: "GREEN",
      },
    ]);

  subscribe: IMetaCloudApi["subscribe"] = (...args) =>
    this.reply("subscribe", args, undefined);

  unsubscribe: IMetaCloudApi["unsubscribe"] = (...args) =>
    this.reply("unsubscribe", args, undefined);

  getHealth: IMetaCloudApi["getHealth"] = (...args) =>
    this.reply("getHealth", args, {
      id: "200",
      displayPhoneNumber: "+55 11 99999-0000",
      verifiedName: "Loja",
      qualityRating: "GREEN",
      canSend: "AVAILABLE",
      errorCode: null,
    });

  send: IMetaCloudApi["send"] = (...args) =>
    this.reply("send", args, {
      waMessageId: "wamid.sent",
      phone: "5511988887777",
      bsuid: "BR.1",
    });

  markRead: IMetaCloudApi["markRead"] = (...args) =>
    this.reply("markRead", args, undefined);

  uploadMedia: IMetaCloudApi["uploadMedia"] = (...args) =>
    this.reply("uploadMedia", args, "900");

  downloadMedia: IMetaCloudApi["downloadMedia"] = (...args) =>
    this.reply("downloadMedia", args, {
      body: Readable.from([Buffer.from("file")]),
      mimeType: "image/jpeg",
    });

  getBusinessProfile: IMetaCloudApi["getBusinessProfile"] = (...args) =>
    this.reply("getBusinessProfile", args, {
      about: "Doces",
      pictureUrl: "https://pps.whatsapp.net/v/photo.jpg",
    });

  downloadPicture: IMetaCloudApi["downloadPicture"] = (...args) =>
    this.reply("downloadPicture", args, {
      body: Readable.from([Buffer.from("photo")]),
      mimeType: "image/jpeg",
    });

  listTemplates: IMetaCloudApi["listTemplates"] = (...args) =>
    this.reply("listTemplates", args, { templates: [], nextCursor: null });

  private async reply<M extends Method>(
    method: M,
    args: unknown[],
    byDefault: Answer<M>,
  ): Promise<Answer<M>> {
    this.calls.push({ method, args });
    const script = this.scripts.get(method) ?? [];
    if (script.length === 0) return byDefault;
    const next = script.shift();
    if (next instanceof Error) throw next;
    return next as Answer<M>;
  }
}
