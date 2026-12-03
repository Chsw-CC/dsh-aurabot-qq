/**
 * 设置房间发言限制
 * 发送: !h1["N"]
 * 收到: _~!N
 */
export const setSpeechRestriction = (level) => {
    return `!h1["${level}"]`;
};
/**
 * 设置房间点播限制
 * 发送: !h2["N"]
 * 收到: _~@N
 */
export const setMusicRestriction = (level) => {
    return `!h2["${level}"]`;
};
/**
 * 同时设置发言和点播限制
 * 发送: !h0["N"]
 * 收到: _~#NN
 */
export const setBothRestrictions = (level) => {
    return `!h0["${level}"]`;
};
