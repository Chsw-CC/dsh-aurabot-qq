export const parameters = {
  "startCommentPolling": [
    "interval"
  ],
  "stopCommentPolling": [],
  "isCommentPollingActive": [],
  "sendComment": [
    "channelId",
    "content",
    "target",
    "mentions"
  ],
  "followUser": [
    "uid"
  ],
  "unfollowUser": [
    "uid"
  ],
  "getFollowedUsers": [
    "maxPages"
  ],
  "getUserInfo": [
    "uid"
  ],
  "isFollowing": [
    "uid"
  ],
  "batchCheckFollowing": [
    "uids"
  ],
  "getPersonalDynamics": [
    "uid",
    "offset"
  ],
  "getDynamicDetail": [
    "dynamicId"
  ],
  "getAllFollowedDynamics": [
    "offset",
    "updateBaseline"
  ],
  "startDynamicPolling": [
    "interval"
  ],
  "stopDynamicPolling": [],
  "isPollingActive": [],
  "setPollInterval": [
    "interval"
  ],
  "getCurrentBaseline": [],
  "setBaseline": [
    "baseline"
  ],
  "comprehensiveSearch": [
    "keyword"
  ],
  "searchUsers": [
    "keyword",
    "options"
  ],
  "searchVideos": [
    "keyword",
    "options"
  ],
  "searchLive": [
    "keyword",
    "options"
  ],
  "searchArticles": [
    "keyword",
    "options"
  ],
  "searchUsersByName": [
    "username",
    "exactMatch"
  ],
  "searchUpUsers": [
    "keyword",
    "options"
  ],
  "getLiveUsers": [],
  "startLivePolling": [
    "interval"
  ],
  "stopLivePolling": [],
  "isLivePollingActive": [],
  "setLivePollInterval": [
    "interval"
  ],
  "getCurrentLiveUsersSummary": [],
  "manualLiveCheck": [],
  "getUserLiveStatus": [
    "mid"
  ],
  "isUserLive": [
    "mid"
  ],
  "enterLiveRoom": [
    "roomId"
  ],
  "leaveLiveRoom": [],
  "getCurrentLiveRoomId": [],
  "isConnectedToLiveRoom": [],
  "getVideoInfo": [
    "bvid"
  ],
  "getVideoConclusion": [
    "bvid",
    "cid",
    "up_mid"
  ],
  "parseExternalUrl": [
    "url",
    "accessKey"
  ],
  "getWbiSignature": [
    "params"
  ]
}
