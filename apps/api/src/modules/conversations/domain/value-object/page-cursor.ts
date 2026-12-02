import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** A place in a list ordered by a time and then an id: the id breaks a tie
 *  between rows of the same millisecond, so none is skipped or repeated. */
export interface PagePosition {
  at: Date;
  id: string;
}

/** Opaque to the client, which only sends back what it got. */
export const encodeCursor = ({ at, id }: PagePosition): string =>
  `${at.getTime()}_${id}`;

/** A cursor the client made up is a bad request, never a 500. */
export const decodeCursor = (value: string): PagePosition => {
  const [time, id, extra] = value.split("_");
  const at = new Date(Number(time));
  if (!time || !id || extra !== undefined || Number.isNaN(at.getTime())) {
    throw new BadRequestError(
      "Invalid cursor",
      undefined,
      ErrorCodes.BAD_REQUEST,
    );
  }
  return { at, id };
};
