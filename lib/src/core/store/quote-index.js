import { importLegacyTables } from "./migrations/sqlite.js";
export async function openQuoteIndex(db, file) {
    db.extend('quote_message', {
        room: 'string',
        id: 'string',
        author: 'string',
        content: 'text',
        created: 'double',
        deleted: { type: 'double', nullable: true, initial: null },
    }, { primary: ['room', 'id'] });
    await db.prepared();
    await importLegacyTables(db, file, 'quote-index-v1', {
        messages: (row, tx) => tx.create('quote_message', { ...row, created: row.created ?? 0 }),
    });
    return {
        async record(room, id, userId, content, at) {
            await db.withTransaction(async (tx) => {
                if (!(await tx.get('quote_message', { room, id }, ['id'])).length)
                    await tx.create('quote_message', {
                        room,
                        id,
                        author: userId,
                        content: content.slice(0, 8192),
                        created: at,
                        deleted: null,
                    });
            });
        },
        async get(room, channelId, id) {
            const [row] = await db.get('quote_message', { room, id });
            if (!row)
                return;
            return row.deleted == null
                ? { id, channelId, userId: row.author, content: row.content, createdAt: row.created }
                : { id, channelId, deletedAt: row.deleted };
        },
        async recall(room, id, at) {
            await db.withTransaction(async (tx) => {
                const [row] = await tx.get('quote_message', { room, id });
                if (!row)
                    await tx.create('quote_message', { room, id, deleted: at });
                else if (row.deleted == null)
                    await tx.set('quote_message', { room, id }, { deleted: at });
            });
        },
    };
}
