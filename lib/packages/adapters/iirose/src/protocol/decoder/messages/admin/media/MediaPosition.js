export const MEDIA_POSITION_RESPONSE_PREFIX = ',';
export const MEDIA_NO_MEDIA_RESPONSE = '_~P';
export const parseMediaPosition = (message) => {
    if (!message || message === MEDIA_NO_MEDIA_RESPONSE)
        return null;
    if (!message.startsWith(MEDIA_POSITION_RESPONSE_PREFIX))
        return null;
    const position = Number(message.slice(1));
    return Number.isFinite(position) ? position : null;
};
export const isMediaSuccess = (message) => {
    return message === MEDIA_POSITION_RESPONSE_PREFIX;
};
