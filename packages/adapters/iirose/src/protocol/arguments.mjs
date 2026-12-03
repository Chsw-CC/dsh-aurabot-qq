export const parameters = {
  "send": [
    "data"
  ],
  "kick": [
    "kickData"
  ],
  "setMaxUser": [
    "setMaxUser"
  ],
  "getRoomMaxUsers": [],
  "setRoomMaxUsers": [
    "count"
  ],
  "getRoomMaxGuests": [],
  "setRoomMaxGuests": [
    "count"
  ],
  "getRoomMinImpression": [],
  "setRoomMinImpression": [
    "score"
  ],
  "whiteList": [
    "whiteList"
  ],
  "getMediaWhitelist": [],
  "addMediaWhitelist": [
    "username",
    "duration",
    "intro"
  ],
  "removeMediaWhitelist": [
    "uid"
  ],
  "clearMediaWhitelist": [],
  "setRoomSpeechLevel": [
    "level"
  ],
  "setRoomMusicLevel": [
    "level"
  ],
  "setRoomBothLevel": [
    "level"
  ],
  "getMuteList": [],
  "muteUser": [
    "type",
    "username",
    "duration",
    "intro"
  ],
  "unmuteUser": [
    "uid"
  ],
  "clearMuteList": [],
  "getBlacklist": [],
  "addBlacklist": [
    "username",
    "duration",
    "intro"
  ],
  "removeBlacklist": [
    "uid"
  ],
  "clearBlacklist": [],
  "broadcast": [
    "broadcast"
  ],
  "getBroadcastRemaining": [],
  "recordBroadcastAck": [],
  "sendRoomNotice": [
    "notice"
  ],
  "stockBuy": [
    "numberData"
  ],
  "stockSell": [
    "numberData"
  ],
  "stockGet": [],
  "bankGet": [],
  "bankDeposit": [
    "amount"
  ],
  "bankWithdraw": [
    "amount"
  ],
  "payment": [
    "uid",
    "money",
    "message"
  ],
  "getBalance": [],
  "cutOne": [
    "cutOne"
  ],
  "cutAll": [],
  "seekMedia": [
    "operation",
    "time"
  ],
  "jumpMedia": [
    "time"
  ],
  "exchangeMedia": [
    "id1",
    "id2"
  ],
  "nextMedia": [],
  "clearMedia": [],
  "makeMusic": [
    "musicOrigin"
  ],
  "requestMusic": [
    "musicOrigin"
  ],
  "getMusicList": [],
  "joinRoom": [
    "moveData"
  ],
  "moveRoom": [
    "roomIdOrMoveData",
    "roomPassword"
  ],
  "getRoomId": [],
  "getRoomListFile": [],
  "getRoomList": [],
  "getRoomStateFile": [],
  "subscribeRoom": [
    "roomId"
  ],
  "unsubscribeRoom": [
    "roomId"
  ],
  "getStore": [],
  "getSellerCenter": [],
  "addToCart": [
    "itemId"
  ],
  "removeFromCart": [
    "itemId"
  ],
  "getPendingPaymentOrders": [],
  "getPendingReceiptOrders": [],
  "getPendingConfirmationOrders": [],
  "getPendingReviewOrders": [],
  "getCompletedOrders": [],
  "getAfterSaleOrders": [],
  "getFavorites": [],
  "getFollowedStores": [],
  "requestUserList": [],
  "getForum": [],
  "getTasks": [],
  "getMoments": [],
  "getLeaderboard": [],
  "summonDice": [
    "diceId"
  ],
  "getChangelog": [],
  "sendLike": [
    "uid",
    "message"
  ],
  "sendDislike": [
    "uid",
    "message"
  ],
  "followUser": [
    "uid"
  ],
  "unfollowUser": [
    "uid"
  ],
  "gradeUser": [
    "uid",
    "score"
  ],
  "cancelGradeUser": [
    "uid"
  ],
  "getUserMomentsByUid": [
    "uid"
  ],
  "getUserByName": [
    "name"
  ],
  "getUserListFile": [],
  "getFollowList": [
    "uid"
  ],
  "getSelfInfo": [],
  "updateSelfInfo": [
    "profileData"
  ],
  "getUserProfileByName": [
    "username"
  ],
  "getFullUserProfileByName": [
    "username"
  ]
}
