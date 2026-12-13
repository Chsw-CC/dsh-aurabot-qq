const parseSingleMemberUpdate = (message) => {
    const parts = message.split('>');
    if (parts.length < 10)
        return;
    const timestamp = parts[0].slice(1);
    const avatar = parts[1];
    const username = parts[2];
    const uid = parts[8];
    const lastPart = parts[parts.length - 1];
    if (parts[3] === "'1") {
        const joinStatusMatch = lastPart.match(/^[^']*'([nd])/);
        if (joinStatusMatch) {
            const status = joinStatusMatch[1];
            return {
                type: 'join',
                timestamp,
                avatar,
                username,
                uid,
                joinType: status === 'n' ? 'new' : 'reconnect',
                color: parts[5],
                title: parts[9] === "'108" ? '花瓣' : parts[9],
                room: lastPart.split("'")[0],
            };
        }
    }
    const secondToLastPart = parts[parts.length - 2];
    if (parts[3] === "'3" && secondToLastPart === '' && lastPart === '2') {
        return {
            type: 'leave',
            timestamp,
            avatar,
            username,
            uid,
            isMove: false,
        };
    }
    const moveRoomIdMarker = "'2";
    if (parts[3].startsWith(moveRoomIdMarker)) {
        const targetRoomIdFromPart3 = parts[3].slice(moveRoomIdMarker.length);
        const moveEndMarker = '3';
        if (lastPart.startsWith(moveEndMarker)) {
            const targetRoomIdFromLastPart = lastPart.slice(moveEndMarker.length);
            if (targetRoomIdFromPart3 === targetRoomIdFromLastPart) {
                return {
                    type: 'leave',
                    timestamp,
                    avatar,
                    username,
                    uid,
                    isMove: true,
                    targetRoomId: targetRoomIdFromPart3,
                    color: parts[5],
                    title: parts[9],
                    room: parts[10],
                };
            }
        }
    }
};
export const memberUpdate = (message) => {
    return parseSingleMemberUpdate(message);
};
