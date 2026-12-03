import { memo, useMemo, useState } from "react";
import { Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiFile, FiImage } from "@/shared/components/icons";
import { ChatBubble } from "@/shared/components/chat/ChatBubble";
import { ChatDaySeparator } from "@/shared/components/chat/ChatDaySeparator";
import type { BubbleMessage } from "@/shared/components/chat/bubbleKind";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";
import { exampleText } from "@/modules/templates/presentation/utils/accountTemplates";

type PreviewMode = "example" | "variables";

interface TemplateChatPreviewProps {
  template: MessageTemplate;
  /** By `TemplateVariable.key`: what was typed beside the preview. */
  values: Record<string, string>;
  /** Who sends it, as the phone shows it. */
  senderName: string;
}

/**
 * The template as the person's phone shows it (`.tplb`): on the chat's
 * background, the header (its file as a placeholder), the text, the footer and
 * the buttons. "Exemplo" puts in each variable what was typed, or else Meta's
 * example; "Variáveis" shows where they go.
 */
export const TemplateChatPreview = memo(function TemplateChatPreview({
  template,
  values,
  senderName,
}: TemplateChatPreviewProps) {
  const { t } = useTranslation("templates");
  const [mode, setMode] = useState<PreviewMode>("example");
  // One moment for the whole life of the preview: a clock that moved on every
  // key typed would only be noise.
  const [sentAt] = useState(() => new Date().toISOString());

  const message = useMemo<BubbleMessage>(() => {
    const fill = (component: "header" | "body") =>
      mode === "example"
        ? exampleText(template, component, values)
        : component === "header"
          ? (template.header ?? "")
          : template.body;
    return {
      type: "template",
      content: {
        text: fill("body"),
        template: {
          name: template.name,
          ...(template.header && { header: fill("header") }),
          ...(template.footer && { footer: template.footer }),
          ...(template.buttons.length > 0 && { buttons: template.buttons }),
        },
      },
      fromMe: false,
      status: null,
      sentAt,
      editedAt: null,
      deletedAt: null,
      deletedScope: null,
      reactions: [],
      error: null,
      senderName: null,
    };
  }, [mode, sentAt, template, values]);

  const modeOptions = useMemo(
    () => [
      { value: "example" as const, label: t("detail.preview.example") },
      { value: "variables" as const, label: t("detail.preview.variables") },
    ],
    [t],
  );

  return (
    <Flex
      direction="column"
      minH={{ base: "360px", md: "460px" }}
      h="full"
      bg="chat.bg"
      borderRadius="xl"
      borderWidth="1px"
      borderColor="border.subtle"
      overflow="hidden"
      role="region"
      aria-label={t("detail.preview.label")}
    >
      <Flex
        align="center"
        gap="2.5"
        minH="52px"
        px="4"
        py="2"
        flexWrap="wrap"
        borderBottomWidth="1px"
        borderColor="border.subtle"
      >
        <DeviceTypeIcon type="WHATSAPP_OFFICIAL" boxSize={6} />
        <Flex direction="column" flex="1" minW={0} lineHeight="1.25">
          <Text fontSize="sm" fontWeight="600" color="chat.text" truncate>
            {senderName}
          </Text>
          <Text fontSize="xs" color="chat.meta">
            {t("detail.preview.business")}
          </Text>
        </Flex>
        <SegmentedControl
          ariaLabel={t("detail.preview.mode")}
          value={mode}
          onChange={setMode}
          options={modeOptions}
        />
      </Flex>
      <Flex
        direction="column"
        gap="3px"
        flex="1"
        minH="0"
        overflowY="auto"
        pt="2"
        pb="6"
        px={{ base: "4", md: "8" }}
      >
        <ChatDaySeparator label={t("detail.preview.today")} />
        {template.headerMedia && (
          <Flex
            align="center"
            justify="center"
            gap="2"
            alignSelf="flex-start"
            w="full"
            maxW="340px"
            h={template.headerMedia === "image" ? "150px" : "56px"}
            borderRadius="lg"
            bg="chat.in"
            color="chat.meta"
            fontSize="xs"
          >
            <Icon boxSize="6" aria-hidden>
              {template.headerMedia === "image" ? <FiImage /> : <FiFile />}
            </Icon>
            {t(`headerMedia.${template.headerMedia}`)}
          </Flex>
        )}
        <ChatBubble
          message={message}
          channel="WHATSAPP_OFFICIAL"
          isFirst={!template.headerMedia}
        />
      </Flex>
    </Flex>
  );
});
