import { generateMessageId } from "../../utils/utils.js";
export default (message, color) => {
    const messageId = generateMessageId();
    if (message === 'cut') {
        return {
            messageId,
            data: `{0${JSON.stringify({
                m: message,
                mc: color,
                i: messageId,
            })}`,
        };
    }
    return {
        messageId,
        data: JSON.stringify({
            m: message,
            mc: color,
            i: messageId,
        }),
    };
};
