import { memo, useState, type FormEvent } from "react";
import { Button, chakra, Flex, IconButton, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { TagColor } from "@pingo/shared-types";
import {
  PopoverBody,
  PopoverContent,
  PopoverRoot,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { TagWithCount } from "@/modules/contacts/domain/entities/Contact";
import { TagColorPicker } from "@/modules/contacts/presentation/components/TagColorPicker";
import { TagDot } from "@/modules/contacts/presentation/components/TagDot";
import {
  useDeleteTag,
  useUpdateTag,
} from "@/modules/contacts/presentation/hooks/useTags";
import { tagErrorKey } from "@/modules/contacts/presentation/utils/tagErrors";
import { FormField } from "@/shared/components/forms/FormField";
import { FiCheck, FiEdit2, FiTrash2, FiX } from "@/shared/components/icons";
import { useNotify } from "@/shared/hooks/useNotify";

interface TagRowProps {
  tag: TagWithCount;
}

type Mode = "view" | "edit" | "delete";

/**
 * A tag of the drawer: its color (a click opens the palette), its label and
 * how many contacts have it. It is renamed in place, and deleted after a
 * question in the row itself that says how many contacts lose it.
 */
export const TagRow = memo(function TagRow({ tag }: TagRowProps) {
  const { t } = useTranslation("contacts");
  const { t: tc } = useTranslation("common");
  const { showError } = useNotify();
  const [mode, setMode] = useState<Mode>("view");
  const [label, setLabel] = useState(tag.label);
  const [error, setError] = useState<string | null>(null);
  const [isPaletteOpen, setPaletteOpen] = useState(false);
  const updateTag = useUpdateTag();
  const deleteTag = useDeleteTag();

  const startEdit = () => {
    setLabel(tag.label);
    setError(null);
    setMode("edit");
  };

  const handleRename = (event: FormEvent) => {
    event.preventDefault();
    const next = label.trim();
    if (!next) return setError(t("tags.errors.labelRequired"));
    if (next === tag.label) return setMode("view");
    updateTag.mutate(
      { id: tag.id, input: { label: next } },
      {
        onSuccess: () => setMode("view"),
        onError: (failure) => {
          const key = tagErrorKey(failure);
          if (key) setError(t(key));
          else showError(failure);
        },
      },
    );
  };

  const handleColor = (color: TagColor) => {
    setPaletteOpen(false);
    if (color === tag.color) return;
    updateTag.mutate(
      { id: tag.id, input: { color } },
      { onError: (failure) => showError(failure) },
    );
  };

  if (mode === "edit") {
    return (
      <chakra.form onSubmit={handleRename} data-cy="tag-row" py="1.5">
        <Flex gap="1.5" align="flex-start">
          <Stack flex="1" gap="0">
            <FormField
              aria-label={t("tags.label")}
              size="sm"
              value={label}
              onChange={(value) => {
                setLabel(value);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setMode("view");
                }
              }}
              error={error ?? undefined}
              maxLength={40}
              autoFocus
            />
          </Stack>
          <IconButton
            type="submit"
            size="sm"
            variant="outline"
            aria-label={tc("actions.save")}
            loading={updateTag.isPending}
          >
            <FiCheck />
          </IconButton>
          <IconButton
            size="sm"
            variant={"quiet" as "ghost"}
            aria-label={tc("actions.cancel")}
            onClick={() => setMode("view")}
          >
            <FiX />
          </IconButton>
        </Flex>
      </chakra.form>
    );
  }

  if (mode === "delete") {
    return (
      <Stack
        data-cy="tag-row"
        role="group"
        aria-label={t("tags.deleteTitle", { label: tag.label })}
        gap="2"
        my="1"
        p="3"
        borderRadius="lg"
        bg="status.error.bg"
        borderWidth="1px"
        borderColor="status.error.border"
      >
        <Text fontSize="sm" fontWeight="500">
          {t("tags.deleteTitle", { label: tag.label })}
        </Text>
        <Text fontSize="xs" color="text.secondary">
          {t("tags.deleteImpact", { count: tag.contactCount })}
        </Text>
        <Flex gap="2" justify="flex-end">
          <Button size="xs" variant="ghost" onClick={() => setMode("view")}>
            {tc("actions.cancel")}
          </Button>
          <Button
            size="xs"
            variant={"danger" as "solid"}
            loading={deleteTag.isPending}
            onClick={() => deleteTag.mutate(tag.id)}
          >
            {t("actions.delete")}
          </Button>
        </Flex>
      </Stack>
    );
  }

  return (
    <Flex
      data-cy="tag-row"
      align="center"
      gap="2.5"
      py="1.5"
      className="group"
      minH="10"
    >
      <PopoverRoot
        open={isPaletteOpen}
        onOpenChange={({ open }) => setPaletteOpen(open)}
        positioning={{ placement: "bottom-start" }}
      >
        <PopoverTrigger asChild>
          <IconButton
            size="xs"
            variant={"quiet" as "ghost"}
            aria-label={t("tags.changeColor", { label: tag.label })}
          >
            <TagDot color={tag.color} size="md" />
          </IconButton>
        </PopoverTrigger>
        {/* Inside the drawer, which hides what is outside it. */}
        <PopoverContent w="auto" portalled={false}>
          <PopoverBody p="2">
            <TagColorPicker value={tag.color} onChange={handleColor} />
          </PopoverBody>
        </PopoverContent>
      </PopoverRoot>
      <Text flex="1" fontSize="sm" truncate>
        {tag.label}
      </Text>
      <Text textStyle="numeric" fontSize="xs" color="text.muted">
        {t("tags.count", { count: tag.contactCount })}
      </Text>
      <Flex gap="0.5">
        <IconButton
          size="xs"
          variant={"quiet" as "ghost"}
          aria-label={t("tags.rename", { label: tag.label })}
          onClick={startEdit}
        >
          <FiEdit2 />
        </IconButton>
        <IconButton
          size="xs"
          variant={"quiet" as "ghost"}
          aria-label={t("tags.delete", { label: tag.label })}
          onClick={() => setMode("delete")}
        >
          <FiTrash2 />
        </IconButton>
      </Flex>
    </Flex>
  );
});
