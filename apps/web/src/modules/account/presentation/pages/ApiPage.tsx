import { useCallback } from "react";
import { Button, Flex, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiDownload, FiCode } from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { useNotify } from "@/shared/hooks/useNotify";
import { downloadJson } from "@/shared/utils/download";
import { buildPostmanCollection } from "@/modules/account/presentation/utils/postmanCollection";
import { ApiTokensSection } from "@/modules/account/presentation/components/ApiTokensSection";
import { ConnectionGuideCard } from "@/modules/account/presentation/components/ConnectionGuideCard";
import { resolveApiUrl } from "@/modules/account/presentation/utils/apiUrl";

/** The tokens, and how agents and integrations connect with them. */
export function ApiPage() {
  const { t } = useTranslation("settings");
  const { showSuccess } = useNotify();

  const handleDownloadCollection = useCallback(() => {
    const collection = buildPostmanCollection(`${resolveApiUrl()}/v1`);
    downloadJson("pingo-api.postman_collection.json", collection);
    showSuccess(t("apiToken.collection.success"));
  }, [showSuccess, t]);

  return (
    <>
      <PageHeader
        icon={FiCode}
        title={t("apiPage.title")}
        description={t("apiPage.description")}
        actions={
          <Button variant="outline" onClick={handleDownloadCollection}>
            <Icon boxSize={3.5}>
              <FiDownload />
            </Icon>
            {t("apiToken.collection.button")}
          </Button>
        }
      />
      <Flex direction="column" gap={6}>
        <ApiTokensSection />
        <ConnectionGuideCard />
      </Flex>
    </>
  );
}
