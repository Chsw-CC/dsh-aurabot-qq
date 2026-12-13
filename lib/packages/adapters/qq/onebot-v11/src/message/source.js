export function messageSource(message, selfId) {
    const group = String(message?.group_id ?? '');
    if (group && group !== '0')
        return { type: 'group', id: group };
    const from = String(message?.sender?.user_id ?? message?.user_id ?? '');
    return { type: 'private', id: from === selfId ? String(message?.target_id ?? '') : from };
}
