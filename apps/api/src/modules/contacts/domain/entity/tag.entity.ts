import type { TagColor, TagDTO, TagWithCountDTO } from "@pingo/shared-types";

export interface TagProps {
  id: string;
  accountId: string;
  label: string;
  color: TagColor;
}

/** A label the account puts on its contacts, to find and pick them. */
export class Tag {
  constructor(private readonly props: TagProps) {}

  get id(): string {
    return this.props.id;
  }

  get label(): string {
    return this.props.label;
  }

  public toJSON(): TagDTO {
    return { id: this.id, label: this.label, color: this.props.color };
  }
}

/** A tag and how many live contacts have it. */
export interface TagWithCount {
  tag: Tag;
  contactCount: number;
}

export const tagWithCountToJSON = ({
  tag,
  contactCount,
}: TagWithCount): TagWithCountDTO => ({ ...tag.toJSON(), contactCount });
