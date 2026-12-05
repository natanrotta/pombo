import { memo, useEffect, useRef } from "react";
import { Button, Flex, Spinner } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";

interface LoadMoreFooterProps {
  isLoading: boolean;
  onLoadMore: () => void;
}

/**
 * The end of a list that has more: it asks for the next page as it comes into
 * view, and keeps a button for whoever gets there by keyboard or without the
 * observer.
 */
export const LoadMoreFooter = memo(function LoadMoreFooter({
  isLoading,
  onLoadMore,
}: LoadMoreFooterProps) {
  const { t } = useTranslation("contacts");
  const ref = useRef<HTMLDivElement>(null);
  const load = useRef(onLoadMore);
  useEffect(() => {
    load.current = onLoadMore;
  }, [onLoadMore]);

  // Observed again after each page: a sentinel still in view after a load
  // asks for the next one.
  useEffect(() => {
    const element = ref.current;
    if (isLoading || !element || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load.current();
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [isLoading]);

  return (
    <Flex ref={ref} justify="center" py="3" data-cy="contacts-load-more">
      {isLoading ? (
        <Spinner size="sm" color="text.muted" aria-label={t("list.loadingMore")} />
      ) : (
        <Button size="xs" variant="ghost" onClick={onLoadMore}>
          {t("list.loadMore")}
        </Button>
      )}
    </Flex>
  );
});
