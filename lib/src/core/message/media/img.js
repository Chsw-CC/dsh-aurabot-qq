import { mimeOf } from "./inspect.js";
import { modelPreviews, previewLimits } from "./preview.js";
export { findFfmpeg, findSharp, shrinkImage, shrinkWithSharp } from "./resize.js";
export async function imageToolBlock(dsh, buf, options = {}) {
    const att = dsh?.attachments || dsh?.get?.('attachments');
    if (!att?.admitPromptContent)
        return null;
    const limits = previewLimits(att);
    try {
        const [preview] = await modelPreviews(dsh, buf, {
            ...options,
            slots: 1,
            maxSide: Math.min(limits.maxSide, options.maxSide || 1024),
            maxBytes: Math.min(limits.totalBytes, limits.maxBytes, options.maxBytes || 500 * 1024),
            maxPixels: limits.maxPixels,
        });
        if (!preview)
            return null;
        const [block] = await att.admitPromptContent([
            { type: 'image', data: preview.bytes.toString('base64'), mediaType: mimeOf(preview.bytes) },
        ]);
        if (block?.type === 'image' && block.attachment) {
            const registered = { ...block };
            delete registered.data;
            return registered;
        }
    }
    catch (error) {
        options.log?.debug?.('工具图片预览不可用：', error.message);
    }
    return null;
}
