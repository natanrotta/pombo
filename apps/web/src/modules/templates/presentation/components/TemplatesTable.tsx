import { memo, useMemo, type ReactNode } from "react";
import { Box, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiChevronRight, FiFileText } from "@/shared/components/icons";
import {
  DataTable,
  type DataTableColumn,
  type DataTableGroup,
} from "@/shared/components/ui/DataTable";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { ToneTile } from "@/shared/components/ui/ToneTile";
import type { AccountTemplate } from "@/modules/templates/domain/entities/Template";
import {
  categoryToneOf,
  groupByCategory,
  snippetOf,
  statusToneOf,
} from "@/modules/templates/presentation/utils/accountTemplates";
import { languageName } from "@/modules/templates/presentation/utils/languageName";

export type TemplatesLayout = "list" | "category";

interface TemplatesTableProps {
  templates: AccountTemplate[];
  layout: TemplatesLayout;
  onOpen: (template: AccountTemplate) => void;
  /** Shown in place of the rows when the filters leave none. */
  empty?: ReactNode;
}

const getRowId = (template: AccountTemplate) => template.id;

/**
 * The templates (`.tbl` of Modelos): name and a line of the text, category,
 * language, status and the sends of the last 30 days, against the busiest one
 * in view. In one list or split by category. A row opens the template.
 */
export const TemplatesTable = memo(function TemplatesTable({
  templates,
  layout,
  onOpen,
  empty,
}: TemplatesTableProps) {
  const { t, i18n } = useTranslation("templates");

  const maxSends = useMemo(
    () => Math.max(0, ...templates.map(({ recentSends }) => recentSends)),
    [templates],
  );

  const groups = useMemo<DataTableGroup<AccountTemplate>[] | undefined>(
    () =>
      layout === "category"
        ? groupByCategory(templates).map(({ category, templates: rows }) => ({
            key: category,
            label: `${t(`category.${category}`, { defaultValue: category })} · ${rows.length}`,
            icon: <CategoryDot category={category} />,
            rows,
          }))
        : undefined,
    [layout, templates, t],
  );

  const columns = useMemo<DataTableColumn<AccountTemplate>[]>(
    () => [
      {
        key: "template",
        header: t("table.template"),
        width: "minmax(220px, 2.4fr)",
        render: (template) => (
          <Flex align="center" gap="3" minW={0}>
            <ToneTile
              icon={FiFileText}
              tone={categoryToneOf(template.category)}
            />
            <Flex direction="column" minW={0} lineHeight="1.35">
              <Text textStyle="mono" fontSize="sm" fontWeight="500" truncate>
                {template.name}
              </Text>
              <Text fontSize="xs" color="text.muted" truncate>
                {snippetOf(template)}
              </Text>
            </Flex>
          </Flex>
        ),
      },
      {
        key: "category",
        header: t("table.category"),
        width: "120px",
        render: (template) => (
          <Flex align="center" gap="2" fontSize="sm" color="text.secondary">
            <CategoryDot category={template.category} />
            <Text as="span" truncate>
              {t(`category.${template.category}`, {
                defaultValue: template.category,
              })}
            </Text>
          </Flex>
        ),
      },
      {
        key: "language",
        header: t("table.language"),
        width: "80px",
        render: (template) => (
          <Text
            textStyle="mono"
            fontSize="xs"
            color="text.secondary"
            title={languageName(template.language, i18n.language)}
          >
            {template.language}
          </Text>
        ),
      },
      {
        key: "status",
        header: t("table.status"),
        width: "130px",
        render: (template) => (
          <StatusBadge
            status={statusToneOf(template.status)}
            label={t(`status.${template.status}`, {
              defaultValue: template.status,
            })}
          />
        ),
      },
      {
        key: "sends",
        header: t("table.sends"),
        width: "130px",
        render: (template) => (
          <Flex align="center" gap="2">
            <Box
              aria-hidden
              flex="1"
              maxW="56px"
              h="1"
              borderRadius="full"
              bg="bg.hover"
              overflow="hidden"
            >
              <Box
                h="full"
                borderRadius="full"
                bg="text.primary"
                style={{
                  width: `${maxSends ? Math.round((template.recentSends / maxSends) * 100) : 0}%`,
                }}
              />
            </Box>
            <Text textStyle="numeric" fontSize="sm" color="text.secondary">
              {template.recentSends.toLocaleString(i18n.language)}
            </Text>
          </Flex>
        ),
      },
      {
        key: "open",
        header: "",
        width: "24px",
        render: () => (
          <Icon boxSize="3.5" color="text.muted" aria-hidden>
            <FiChevronRight />
          </Icon>
        ),
      },
    ],
    [i18n.language, maxSends, t],
  );

  return (
    <DataTable
      columns={columns}
      rows={templates}
      groups={groups}
      getRowId={getRowId}
      ariaLabel={t("table.label")}
      onRowClick={onOpen}
      rowHeight="60px"
      minWidth="760px"
      empty={empty}
    />
  );
});

/** The colored dot of a category: its tone, as a 7px disc. */
function CategoryDot({ category }: { category: string }) {
  return (
    <Box
      as="span"
      aria-hidden
      display="inline-block"
      boxSize="7px"
      borderRadius="full"
      flexShrink={0}
      bg={`status.${categoryToneOf(category)}.fg`}
    />
  );
}
