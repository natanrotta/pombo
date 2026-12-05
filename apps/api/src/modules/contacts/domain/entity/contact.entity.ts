import type { ContactDTO, ContactSource, TagDTO } from "@pingo/shared-types";
import type { Phone } from "../value-object/phone";

export type ContactNameSource = "CHANNEL" | "USER";

export interface ContactProps {
  id: string;
  accountId: string;
  name: string;
  nameSource: ContactNameSource;
  /** Lower case. */
  email: string | null;
  phone: Phone | null;
  tags: TagDTO[];
  source: ContactSource;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A person of the account, with the ways to reach them. */
export class Contact {
  constructor(private readonly props: ContactProps) {}

  get id(): string {
    return this.props.id;
  }

  get name(): string {
    return this.props.name;
  }

  /** CHANNEL: the name came from a channel or stands in for one, and may be
   *  replaced; USER: a person gave it. */
  get nameSource(): ContactNameSource {
    return this.props.nameSource;
  }

  get email(): string | null {
    return this.props.email;
  }

  get phone(): Phone | null {
    return this.props.phone;
  }

  get tagIds(): string[] {
    return this.props.tags.map((tag) => tag.id);
  }

  /** Only an import reads a deleted contact: to bring it back. */
  get isDeleted(): boolean {
    return this.props.deletedAt !== null;
  }

  public toJSON(): ContactDTO {
    const { phone } = this.props;
    return {
      id: this.id,
      name: this.props.name,
      email: this.props.email,
      phone: phone
        ? {
            e164: phone.e164,
            country: phone.country,
            nationalNumber: phone.nationalNumber,
          }
        : null,
      tags: this.props.tags,
      source: this.props.source,
      createdAt: this.props.createdAt.toISOString(),
      updatedAt: this.props.updatedAt.toISOString(),
    };
  }
}
