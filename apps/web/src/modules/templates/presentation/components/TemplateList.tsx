import { useState } from "react";
import { Button, Flex, SimpleGrid } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiFileText } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { TemplateCard } from "@/modules/templates/presentation/components/TemplateCard";
import { TemplateFiltersBar } from "@/modules/templates/presentation/components/TemplateFiltersBar";
import { useTemplateFilters } from "@/modules/templates/presentation/hooks/useTemplateFilters";
import type { TemplateFilters } from "@/modules/templates/presentation/utils/filterTemplates";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

/** An account can have hundreds, and each one has a preview. */
const PAGE_SIZE = 24;

interface TemplateListProps {
  templates: MessageTemplate[];
}

/** Mount it with the device as `key`, to start again with each one. */
export function TemplateList({ templates }: TemplateListProps) {
  const { t } = useTranslation("templates");
  const { filters, setFilters, options, filtered } =
    useTemplateFilters(templates);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const handleFiltersChange = (next: TemplateFilters) => {
    setFilters(next);
    setLimit(PAGE_SIZE);
  };

  return (
    <Flex direction="column" gap={4}>
      <TemplateFiltersBar
        filters={filters}
        onChange={handleFiltersChange}
        options={options}
      />
      {filtered.length === 0 ? (
        <EmptyState
          icon={FiFileText}
          title={t("noResults.title")}
          description={t("noResults.description")}
          size="sm"
        />
      ) : (
        <SimpleGrid
          columns={{ base: 1, md: 2, xl: 3 }}
          gap={3}
          alignItems="start"
        >
          {filtered.slice(0, limit).map((template) => (
            <TemplateCard key={template.id} template={template} />
          ))}
        </SimpleGrid>
      )}
      {filtered.length > limit && (
        <Button
          variant="outline"
          alignSelf="center"
          onClick={() => setLimit((current) => current + PAGE_SIZE)}
        >
          {t("showMore", { count: filtered.length - limit })}
        </Button>
      )}
    </Flex>
  );
}
