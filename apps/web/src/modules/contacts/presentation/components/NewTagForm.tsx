import { useState, type FormEvent } from "react";
import { Button, chakra, Flex, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { TagColor } from "@pingo/shared-types";
import { TagColorPicker } from "@/modules/contacts/presentation/components/TagColorPicker";
import { useCreateTag } from "@/modules/contacts/presentation/hooks/useTags";
import { DEFAULT_TAG_COLOR } from "@/modules/contacts/presentation/utils/tagColors";
import { tagErrorKey } from "@/modules/contacts/presentation/utils/tagErrors";
import { FormField } from "@/shared/components/forms/FormField";
import { useNotify } from "@/shared/hooks/useNotify";

interface NewTagFormProps {
  onDone: () => void;
}

/** A new tag: its label and one of the eight colors. */
export function NewTagForm({ onDone }: NewTagFormProps) {
  const { t } = useTranslation("contacts");
  const { t: tc } = useTranslation("common");
  const { showError } = useNotify();
  const [label, setLabel] = useState("");
  const [color, setColor] = useState<TagColor>(DEFAULT_TAG_COLOR);
  const [error, setError] = useState<string | null>(null);
  const createTag = useCreateTag();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const value = label.trim();
    if (!value) return setError(t("tags.errors.labelRequired"));
    createTag.mutate(
      { label: value, color },
      {
        onSuccess: onDone,
        onError: (failure) => {
          const key = tagErrorKey(failure);
          if (key) setError(t(key));
          else showError(failure);
        },
      },
    );
  };

  return (
    <chakra.form
      onSubmit={handleSubmit}
      data-cy="new-tag-form"
      p="3"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="lg"
      bg="bg.sunken"
    >
      <Stack gap="3">
        <FormField
          label={t("tags.newLabel")}
          size="sm"
          value={label}
          onChange={(value) => {
            setLabel(value);
            setError(null);
          }}
          error={error ?? undefined}
          maxLength={40}
          autoFocus
        />
        <TagColorPicker value={color} onChange={setColor} />
        <Flex gap="2" justify="flex-end">
          <Button size="xs" variant="ghost" onClick={onDone}>
            {tc("actions.cancel")}
          </Button>
          <Button size="xs" type="submit" loading={createTag.isPending}>
            {t("tags.create")}
          </Button>
        </Flex>
      </Stack>
    </chakra.form>
  );
}
