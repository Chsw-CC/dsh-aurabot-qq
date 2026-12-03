export const parameters = {
  "sendMessage": [
    "payload"
  ],
  "sendStreamMessage": [
    "payload"
  ],
  "editMessage": [
    "payload"
  ],
  "uploadImageKey": [
    "image"
  ],
  "uploadVideoKey": [
    "video"
  ],
  "uploadAudioKey": [
    "audio"
  ],
  "uploadFileKey": [
    "file",
    "fileName"
  ],
  "uploadImage": [
    "image"
  ],
  "uploadVideo": [
    "video"
  ],
  "uploadAudio": [
    "audio"
  ],
  "uploadFile": [
    "fileData",
    "fileName"
  ],
  "deleteMessage": [
    "chatId",
    "msgId"
  ],
  "_getGuild": [
    "guildId"
  ],
  "getGuild": [
    "guildId"
  ],
  "_getUser": [
    "userId"
  ],
  "getUser": [
    "userId"
  ],
  "getGuildMember": [
    "guildId",
    "userId"
  ],
  "getBotInfo": [],
  "getBotGroups": [
    "page",
    "size"
  ],
  "getGuildMembers": [
    "guildId",
    "page",
    "size"
  ],
  "getMessageList": [
    "channelId",
    "messageId",
    "options"
  ],
  "_getMessage": [
    "channelId",
    "messageId"
  ],
  "toUniversalMessage": [
    "msg"
  ],
  "getMessage": [
    "channelId",
    "messageId"
  ],
  "setBoard": [
    "chatId",
    "contentType",
    "content",
    "options"
  ],
  "setAllBoard": [
    "contentType",
    "content",
    "options"
  ],
  "getChannel": [
    "channelId",
    "guildId"
  ],
  "dismissBoard": [
    "chatId",
    "chatType",
    "memberId"
  ],
  "dismissAllBoard": [],
  "muteGuildMember": [
    "guildId",
    "userId",
    "duration"
  ],
  "kickGuildMember": [
    "guildId",
    "userId"
  ],
  "setGroupMessageTypeLimit": [
    "guildId",
    "types"
  ],
  "setGuildMemberRole": [
    "guildId",
    "userId",
    "roleId"
  ],
  "unsetGuildMemberRole": [
    "guildId",
    "userId",
    "roleId"
  ],
  "getGuildRoleList": [
    "guildId",
    "next"
  ],
  "createGuildRole": [
    "guildId",
    "data"
  ],
  "updateGuildRole": [
    "guildId",
    "roleId",
    "data"
  ],
  "deleteGuildRole": [
    "guildId",
    "roleId"
  ]
}
