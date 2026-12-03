import type { MessageTemplateDTO } from "@pingo/shared-types";
import {
  readTemplate,
  type TemplateToSend,
} from "../value-object/template-definition";

export interface MessageTemplateProps {
  id: string;
  officialAccountId: string;
  metaTemplateId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  quality: string | null;
  rejectedReason: string | null;
  parameterFormat: string;
  components: unknown[];
  updatedAt: Date;
}

/** A template of Meta's, ready to be shown and sent. */
export class MessageTemplate {
  private readonly parts;

  constructor(private readonly props: MessageTemplateProps) {
    this.parts = readTemplate(props.category, props.components);
  }

  get id(): string {
    return this.props.id;
  }

  get officialAccountId(): string {
    return this.props.officialAccountId;
  }

  get metaTemplateId(): string {
    return this.props.metaTemplateId;
  }

  get canSend(): boolean {
    return this.props.status === "APPROVED" && this.parts.isSupported;
  }

  toSend(): TemplateToSend {
    const { name, language, parameterFormat } = this.props;
    return { name, language, parameterFormat, parts: this.parts };
  }

  toJSON(): MessageTemplateDTO {
    const { header, headerMedia, body, footer, buttons, variables } =
      this.parts;
    return {
      id: this.id,
      name: this.props.name,
      language: this.props.language,
      category: this.props.category,
      status: this.props.status,
      quality: this.props.quality,
      rejectedReason: this.props.rejectedReason,
      canSend: this.canSend,
      header,
      headerMedia,
      body,
      footer,
      buttons: buttons.map(({ text }) => text),
      variables,
      updatedAt: this.props.updatedAt.toISOString(),
    };
  }
}
