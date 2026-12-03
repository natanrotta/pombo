import { Box, Flex, Skeleton } from "@chakra-ui/react";

interface TableSkeletonProps {
  /** How many rows to draw. */
  rows?: number;
  /** How many columns after the leading avatar column. */
  columns?: number;
  /** Draw the leading round avatar or logo. */
  hasAvatar?: boolean;
}

const WIDTHS = ["70%", "45%", "60%", "35%", "50%"];

/** The table while it loads: the same header band and row rhythm as
 *  `DataTable`, inside a `Panel`. */
export function TableSkeleton({
  rows = 6,
  columns = 3,
  hasAvatar = true,
}: TableSkeletonProps) {
  const template = [
    hasAvatar ? "minmax(0, 2fr)" : null,
    ...Array.from({ length: columns }, () => "minmax(0, 1fr)"),
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Box aria-hidden data-cy="table-skeleton">
      <Box
        display="grid"
        gridTemplateColumns={template}
        gap="4"
        px="5"
        h="34px"
        alignItems="center"
        bg="bg.sunken"
        borderBottomWidth="1px"
        borderColor="border.subtle"
      >
        {Array.from({ length: columns + (hasAvatar ? 1 : 0) }, (_, index) => (
          <Skeleton key={index} h="2.5" w="40%" borderRadius="sm" />
        ))}
      </Box>
      {Array.from({ length: rows }, (_, row) => (
        <Box
          key={row}
          display="grid"
          gridTemplateColumns={template}
          gap="4"
          px="5"
          h="52px"
          alignItems="center"
          borderBottomWidth={row === rows - 1 ? "0" : "1px"}
          borderColor="border.subtle"
        >
          {hasAvatar ? (
            <Flex align="center" gap="3">
              <Skeleton boxSize="7" borderRadius="full" flexShrink={0} />
              <Skeleton
                h="3"
                w={WIDTHS[row % WIDTHS.length]}
                borderRadius="sm"
              />
            </Flex>
          ) : null}
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton
              key={column}
              h="3"
              w={WIDTHS[(row + column + 1) % WIDTHS.length]}
              borderRadius="sm"
            />
          ))}
        </Box>
      ))}
    </Box>
  );
}
