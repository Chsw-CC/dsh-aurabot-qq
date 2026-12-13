export async function removeSeededOwnerFacts(store) {
    for (const row of store.ownerFacts())
        await store.remove(row.id);
}
