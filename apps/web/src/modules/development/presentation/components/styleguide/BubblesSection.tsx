import { Flex, SimpleGrid, Stack, Text, Theme } from "@chakra-ui/react";
import { ChatBubble } from "@/shared/components/chat/ChatBubble";
import { ChatDaySeparator } from "@/shared/components/chat/ChatDaySeparator";
import { StyleguideSection } from "./StyleguideSection";
import { BUBBLE_SAMPLES } from "./bubbleSamples";

/** One conversation wall with every specimen, in one appearance. */
function BubbleWall({ appearance }: { appearance: "light" | "dark" }) {
  return (
    <Theme
      appearance={appearance}
      hasBackground={false}
      borderRadius="xl"
      overflow="hidden"
    >
      <Flex
        data-cy={`bubble-wall-${appearance}`}
        direction="column"
        gap="1.5"
        bg="chat.bg"
        px={{ base: 3, md: 5 }}
        pt="2"
        pb="6"
        borderRadius="xl"
        borderWidth="1px"
        borderColor="border.subtle"
      >
        <ChatDaySeparator
          label={
            appearance === "light" ? "Hoje · tema claro" : "Hoje · tema escuro"
          }
        />
        {BUBBLE_SAMPLES.map(({ id, caption, canRetry, ...sample }) => (
          <Stack key={id} gap="1" data-sample={id}>
            <ChatBubble {...sample} onRetry={canRetry ? () => {} : undefined} />
            <Text
              textStyle="caption"
              color="chat.meta"
              alignSelf={sample.message.fromMe ? "flex-end" : "flex-start"}
              mb="2"
            >
              {caption}
            </Text>
          </Stack>
        ))}
      </Flex>
    </Theme>
  );
}

/**
 * Every kind of message bubble (`shared/components/chat`), side by side in
 * both themes, so the two can be judged together without switching.
 */
export function BubblesSection() {
  return (
    <StyleguideSection id="bubbles" title="Balões de mensagem">
      <SimpleGrid columns={{ base: 1, lg: 2 }} gap={4}>
        <BubbleWall appearance="light" />
        <BubbleWall appearance="dark" />
      </SimpleGrid>
    </StyleguideSection>
  );
}
