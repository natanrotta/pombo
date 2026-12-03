import { httpClient } from "@/core/http/httpClient";

/** The full address of a path of the API (`/media/avatars/…`), for what the
 *  browser loads by itself: an `<img>`, an `EventSource`. */
export const apiUrl = (path: string): string =>
  `${httpClient.defaults.baseURL ?? ""}${path}`;
