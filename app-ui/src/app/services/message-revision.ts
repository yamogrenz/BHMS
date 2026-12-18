export interface MessageQuote {
  id: number | string;
  body: string | null;
  revision?: number | null;
}

export interface MessageRevision {
  record_context?: import('../components/shared/message-owner/owner-message').MessageRecord;
  id: number;
  body: string;
  message_revision?: number;
  edited_at?: string | null;
  unsent_at?: string | null;
  reactions?: { emoji: string; count: number }[];
  my_reaction?: string | null;
  reply?: MessageQuote | null;
}

export function applyMessageRevision<T extends MessageRevision>(message: T, update: MessageRevision): T {
  const ownVersion = update.message_revision ?? 0, currentVersion = message.message_revision ?? 0;
  const quote = update.reply, oldQuote = message.reply;
  if (ownVersion <= currentVersion) {
    return quote && oldQuote && Number(quote.id) === Number(oldQuote.id) && (quote.revision ?? 0) > (oldQuote.revision ?? 0)
      ? { ...message, reply: quote } : message;
  }
  return {
    ...message,
    body: update.body,
    message_revision: update.message_revision,
    edited_at: update.edited_at,
    unsent_at: update.unsent_at,
    reactions: update.reactions ?? message.reactions,
    my_reaction: update.my_reaction === undefined ? message.my_reaction : update.my_reaction,
    reply: update.reply === undefined ? oldQuote : update.reply,
    ...(update.unsent_at ? { photos: [], video: null, reply: null, record_context: undefined } : {}),
  };
}
