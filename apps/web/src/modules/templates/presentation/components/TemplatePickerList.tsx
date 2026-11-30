import { memo, useMemo, useState } from "react";
import { chakra, Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FiFileText } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { useTemplates } from "@/modules/templates/presentation/hooks/useTemplates";
import { searchTemplates } from "@/modules/templates/presentation/utils/filterTemplates";
import { templatesPath } from "@/modules/templates/presentation/utils/templatesPath";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

interface TemplatePickerListProps {
  deviceId: string;
  onSelect: (template: MessageTemplate) => void;
}

/** The templates that can be sent now. */
export function TemplatePickerList({
  deviceId,
  onSelect,
}: TemplatePickerListProps) {
  const { t } = useTranslation("templates");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useTemplates(deviceId);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);

  const sendable = useMemo(
    () => (data?.templates ?? []).filter(({ canSend }) => canSend),
    [data],
  );
  const found = useMemo(
    () => searchTemplates(sendable, debouncedSearch),
    [sendable, debouncedSearch],
  );

  if (isLoading) return <SectionCardSkeleton lines={4} />;
  if (isError && !data) {
    return (
      <EmptyState
        icon={FiFileText}
        title={t("error.title")}
        description={t("error.description")}
        actionLabel={tc("actions.retry")}
        onAction={() => void refetch()}
        size="sm"
      />
    );
  }
  if (sendable.length === 0) {
    return (
      <EmptyState
        icon={FiFileText}
        title={t("picker.empty.title")}
        description={t("picker.empty.description")}
        actionLabel={t("picker.empty.action")}
        onAction={() => navigate(templatesPath(deviceId))}
        size="sm"
      />
    );
  }

  return (
    <Stack gap={3}>
      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t("searchPlaceholder")}
      />
      {found.length === 0 ? (
        <EmptyState
          icon={FiFileText}
          title={t("noResults.title")}
          description={t("noResults.description")}
          size="sm"
        />
      ) : (
        <Flex as="ul" listStyleType="none" direction="column" gap={2}>
          {found.map((template) => (
            <li key={template.id}>
              <TemplateOption template={template} onSelect={onSelect} />
            </li>
          ))}
        </Flex>
      )}
    </Stack>
  );
}

interface TemplateOptionProps {
  template: MessageTemplate;
  onSelect: (template: MessageTemplate) => void;
}

const TemplateOption = memo(function TemplateOption({
  template,
  onSelect,
}: TemplateOptionProps) {
  const { t } = useTranslation("templates");
  return (
    <chakra.button
      type="button"
      onClick={() => onSelect(template)}
      display="block"
      w="full"
      textAlign="left"
      p={3}
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="lg"
      cursor="pointer"
      transition="background-color 150ms ease, border-color 150ms ease"
      _hover={{ bg: "bg.hover", borderColor: "border.strong" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "1px",
      }}
    >
      <Text textStyle="label" color="text.primary" wordBreak="break-all">
        {template.name}
      </Text>
      <Text textStyle="caption" color="text.muted">
        {template.language}
        {" · "}
        {t(`category.${template.category}`, {
          defaultValue: template.category,
        })}
      </Text>
      <Text textStyle="caption" color="text.secondary" lineClamp={2} mt={1}>
        {template.body}
      </Text>
    </chakra.button>
  );
});
