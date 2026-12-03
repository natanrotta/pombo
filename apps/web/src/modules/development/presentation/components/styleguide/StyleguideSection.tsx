import type { ReactNode } from "react";
import { Box, Heading } from "@chakra-ui/react";

interface StyleguideSectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

/** One block of the styleguide: a panel with a title, reachable by `data-cy`. */
export function StyleguideSection({
  id,
  title,
  children,
}: StyleguideSectionProps) {
  return (
    <Box
      as="section"
      data-cy={`styleguide-${id}`}
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="2xl"
      boxShadow="shadow.card"
      p={{ base: 4, md: 6 }}
    >
      <Heading as="h2" textStyle="title" mb={4}>
        {title}
      </Heading>
      {children}
    </Box>
  );
}
