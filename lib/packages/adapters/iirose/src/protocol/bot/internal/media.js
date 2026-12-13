import { internalMethods } from "./base.js";
import { IIROSE_WSsend, sendAndWaitForResponsePrefixes } from "../../utils/ws/index.js";
import cutOneFunction from "../../encoder/admin/media/media_cut.js";
import cutAllFunction from "../../encoder/admin/media/media_clear.js";
import mediaOperationFunction from "../../encoder/admin/media/media_operation.js";
import mediaExchangeFunction from "../../encoder/admin/media/media_exchange.js";
import mediaGotoFunction from "../../encoder/admin/media/media_goto.js";
import mediaCard from "../../encoder/messages/media_card.js";
import mediaData from "../../encoder/messages/media_data.js";
import getMusicListFunction, { parseMusicList, MEDIA_LIST_RESPONSE_PREFIX, } from "../../encoder/system/media/getMusicList.js";
import { MEDIA_POSITION_RESPONSE_PREFIX, MEDIA_NO_MEDIA_RESPONSE, parseMediaPosition, isMediaSuccess, } from "../../decoder/messages/admin/media/MediaPosition.js";
export const mediaMethods = internalMethods({
    cutOne(cutOne) {
        cutOne && cutOne.hasOwnProperty('id')
            ? IIROSE_WSsend(this.bot, cutOneFunction(cutOne.id))
            : IIROSE_WSsend(this.bot, cutOneFunction());
    },
    cutAll() {
        IIROSE_WSsend(this.bot, cutAllFunction());
    },
    async seekMedia(operation, time) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, mediaOperationFunction(operation, time), [MEDIA_POSITION_RESPONSE_PREFIX, MEDIA_NO_MEDIA_RESPONSE]);
        return parseMediaPosition(response ?? '');
    },
    async jumpMedia(time) {
        const response = await sendAndWaitForResponsePrefixes(this.bot, mediaGotoFunction(time), [
            MEDIA_POSITION_RESPONSE_PREFIX,
            MEDIA_NO_MEDIA_RESPONSE,
        ]);
        return parseMediaPosition(response ?? '');
    },
    exchangeMedia(id1, id2) {
        IIROSE_WSsend(this.bot, mediaExchangeFunction(id1, id2));
    },
    async nextMedia() {
        const response = await sendAndWaitForResponsePrefixes(this.bot, cutOneFunction(), [
            MEDIA_POSITION_RESPONSE_PREFIX,
            MEDIA_NO_MEDIA_RESPONSE,
        ]);
        return isMediaSuccess(response ?? '');
    },
    clearMedia() {
        IIROSE_WSsend(this.bot, cutAllFunction());
    },
    makeMusic(musicOrigin) {
        this.requestMusic(musicOrigin);
    },
    requestMusic(musicOrigin) {
        const { type, name, signer, cover, link, url, duration, bitRate, color, lyrics, origin } = musicOrigin;
        IIROSE_WSsend(this.bot, mediaData(type, name, signer, cover, link, url, duration, lyrics, origin));
        const mediaCardResult = mediaCard(type, name, signer, cover, color, duration, bitRate, origin);
        IIROSE_WSsend(this.bot, mediaCardResult.data);
    },
    async getMusicList() {
        const response = await this.bot.sendAndWaitForResponse(getMusicListFunction(), MEDIA_LIST_RESPONSE_PREFIX, true);
        if (response) {
            return parseMusicList(response);
        }
        return null;
    },
});
