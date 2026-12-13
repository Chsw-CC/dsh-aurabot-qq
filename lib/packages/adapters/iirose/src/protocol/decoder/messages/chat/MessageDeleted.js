export function MessageDeleted(bot, message) {
    const publicDeleteMatch = message.match(/^v0#([^_]+)_([^"]+)"?$/);
    if (publicDeleteMatch) {
        const [, userId, messageId] = publicDeleteMatch;
        const channelId = bot.config.roomId;
        return {
            type: 'message-deleted',
            userId,
            messageId,
            channelId,
            timestamp: Date.now(),
        };
    }
    const privateDeleteMatch = message.match(/^v0\*([^"]+)"([^_]+)_(\d+)$/);
    if (privateDeleteMatch) {
        const [, receiverId, senderId, messageId] = privateDeleteMatch;
        const channelId = `private:${senderId === bot.selfId ? receiverId : senderId}`;
        return {
            type: 'message-deleted',
            userId: senderId,
            messageId,
            channelId,
            timestamp: Date.now(),
        };
    }
    return null;
}
