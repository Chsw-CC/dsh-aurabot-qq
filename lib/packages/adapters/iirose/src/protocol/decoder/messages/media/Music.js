import { decode } from "../../../utils/entities.js";
export const music = (message) => {
    if (message.substring(0, 2) === '&1') {
        const tmp = message.substring(2).split('>');
        if (tmp.length >= 9 && tmp[8] === '') {
            const msg = {
                url: `http${tmp[0].split(' ')[0]}`,
                link: `http${tmp[0].split(' ')[1]}`,
                duration: Number(tmp[1]),
                title: decode(tmp[2]),
                singer: decode(tmp[3].substring(2)),
                owner: tmp[4],
                pic: `http${tmp[6]}`,
            };
            const lyrics = tmp[9] && tmp.slice(9).join('>').trim();
            if (lyrics)
                return { ...msg, lyrics };
            return msg;
        }
    }
};
