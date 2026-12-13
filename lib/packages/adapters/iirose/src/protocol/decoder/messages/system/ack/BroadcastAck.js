export const broadcastAck = (message) => {
    return message.trim() === 'Ds' ? true : undefined;
};
