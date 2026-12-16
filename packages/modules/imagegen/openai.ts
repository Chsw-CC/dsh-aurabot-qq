import { mimeOf } from '../../../src/core/message/media/inspect.ts'
import { GIF_FIELDS } from './format.ts'

export function openAIRequest(c, prompt, refs) {
  const image = refs[0]
  const body = {
    model: c.model,
    prompt,
    size: c.size,
    n: 1,
    ...(c.gif ? GIF_FIELDS : { response_format: 'b64_json', image_size: c.size }),
  }
  let requestBody
  if (image) {
    requestBody = new FormData()
    refs.forEach((buf, index) =>
      requestBody.append(
        refs.length > 1 ? 'image[]' : 'image',
        new Blob([buf], { type: mimeOf(buf) }),
        `reference-${index + 1}.` + mimeOf(buf).split('/')[1],
      ),
    )
    for (const [key, value] of Object.entries({
      prompt,
      model: c.model,
      size: c.size,
      ...(c.gif ? GIF_FIELDS : {}),
    }))
      requestBody.append(key, value)
  }
  return { body, requestBody, path: image ? 'edits' : 'generations' }
}
