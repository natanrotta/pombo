import type { InfiniteData } from "@tanstack/react-query";
import type {
  InstagramInteraction,
  InstagramInteractionsPage,
} from "@/modules/instagram/domain/entities/Instagram";

/** Puts the newest copy of an interaction where it was, in every page that has
 *  it. The same data when it is in none, so nothing renders again. */
export function replaceInteraction(
  data: InfiniteData<InstagramInteractionsPage> | undefined,
  updated: InstagramInteraction,
): InfiniteData<InstagramInteractionsPage> | undefined {
  if (!data) return data;
  let found = false;
  const pages = data.pages.map((page) => {
    if (!page.interactions.some(({ id }) => id === updated.id)) return page;
    found = true;
    return {
      ...page,
      interactions: page.interactions.map((interaction) =>
        interaction.id === updated.id ? updated : interaction,
      ),
    };
  });
  return found ? { ...data, pages } : data;
}
