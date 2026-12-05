/** A chat that Pingo marked as read: the messages that this mark read (their
 *  `read_at` is `readAt`) still owe the other person their receipt. */
export interface ReadReceiptWork {
  chatId: string;
  /** ISO 8601: the `read_at` that the local mark gave them. */
  readAt: string;
}
