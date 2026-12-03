import { Flex, SimpleGrid, Stack, Text, Theme } from "@chakra-ui/react";
import { FiEyeOff, FiInbox, FiMessageCircle } from "@/shared/components/icons";
import { ChatBubble } from "@/shared/components/chat/ChatBubble";
import { ChatDaySeparator } from "@/shared/components/chat/ChatDaySeparator";
import { MessageActionBar } from "@/shared/components/chat/MessageActionBar";
import { ReactionPicker } from "@/shared/components/chat/ReactionPicker";
import { ReplyChip } from "@/shared/components/chat/ReplyChip";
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

const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const noop = () => {};

const sample = (id: string) => {
  const found = BUBBLE_SAMPLES.find((one) => one.id === id);
  if (!found) throw new Error(`No bubble sample ${id}`);
  return found.message;
};

/** The actions of a message, always shown here (in a chat they show on
 *  hover, on focus and on a touch screen), the reaction picker and the
 *  "Respondendo a…" chip above the composer, in one appearance. */
function ActionsWall({ appearance }: { appearance: "light" | "dark" }) {
  return (
    <Theme
      appearance={appearance}
      hasBackground={false}
      borderRadius="xl"
      overflow="hidden"
    >
      <Flex
        data-cy={`actions-wall-${appearance}`}
        direction="column"
        gap="3"
        bg="chat.bg"
        p={{ base: 3, md: 5 }}
        borderRadius="xl"
        borderWidth="1px"
        borderColor="border.subtle"
        css={{ "& [data-cy=message-actions]": { opacity: 1 } }}
      >
        <ChatBubble
          message={sample("text-in")}
          isFirst
          toolbar={
            <MessageActionBar
              reactions={REACTIONS}
              myReaction={null}
              onReact={noop}
              onReply={noop}
              onCopy={noop}
              deleteScopes={["me"]}
              onDelete={noop}
              fromMe={false}
            />
          }
        />
        <ChatBubble
          message={sample("ig-comment")}
          channel="INSTAGRAM"
          toolbar={
            <MessageActionBar
              reactions={[]}
              myReaction={null}
              onCopy={noop}
              deleteScopes={["me"]}
              onDelete={noop}
              fromMe={false}
              menuItems={[
                {
                  value: "reply-public",
                  label: "Responder em público",
                  icon: FiMessageCircle,
                  onSelect: noop,
                },
                {
                  value: "reply-private",
                  label: "Responder no privado",
                  icon: FiInbox,
                  onSelect: noop,
                },
                {
                  value: "hide",
                  label: "Ocultar",
                  icon: FiEyeOff,
                  onSelect: noop,
                },
              ]}
            />
          }
        />
        <ChatBubble
          message={sample("text-out-read")}
          isFirst
          toolbar={
            <MessageActionBar
              reactions={REACTIONS}
              myReaction="❤️"
              onReact={noop}
              onReply={noop}
              onCopy={noop}
              deleteScopes={["everyone", "me"]}
              onDelete={noop}
              fromMe
            />
          }
        />
        <Text textStyle="caption" color="chat.meta">
          Barra de ações · Reagir, Responder e Mais (Copiar, Apagar; num
          comentário do Instagram, Responder em público, no privado e Ocultar)
        </Text>
        <Flex justify="center">
          <ReactionPicker
            options={REACTIONS}
            selected="❤️"
            onPick={noop}
            label="Reações"
          />
        </Flex>
        <Text textStyle="caption" color="chat.meta" textAlign="center">
          Seletor de reação · a nossa marcada
        </Text>
        <Stack gap="2" bg="bg.surface" p="3" borderRadius="lg">
          <ReplyChip
            author="Ana Souza"
            text="Vocês entregam no sábado?"
            fromMe={false}
            onCancel={noop}
          />
          <ReplyChip
            author={null}
            text="Entregamos, sim, até as 14h."
            fromMe
            onCancel={noop}
          />
        </Stack>
        <Text textStyle="caption" color="chat.meta">
          Respondendo a… · acima do campo de mensagem
        </Text>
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
        <ActionsWall appearance="light" />
        <ActionsWall appearance="dark" />
      </SimpleGrid>
    </StyleguideSection>
  );
}
