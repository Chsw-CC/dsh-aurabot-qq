import { generateMessageId } from '../../utils/utils.ts'

export default (uid, message, color) => {
  const messageId = generateMessageId()
  return {
    messageId,
    data: JSON.stringify({
      g: uid,
      m: message,
      mc: color,
      i: messageId,
    }),
  }
}
