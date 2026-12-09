import { Internal } from './internal/base.mjs'
import { roomMethods } from './internal/room.mjs'
import { adminMethods } from './internal/admin.mjs'
import { mediaMethods } from './internal/media.mjs'
import { broadcastMethods } from './internal/broadcast.mjs'
import { economyMethods } from './internal/economy.mjs'
import { userMethods } from './internal/user.mjs'
import { storeMethods } from './internal/store.mjs'
import { systemMethods } from './internal/system.mjs'
Object.assign(Internal.prototype, roomMethods)
Object.assign(Internal.prototype, adminMethods)
Object.assign(Internal.prototype, mediaMethods)
Object.assign(Internal.prototype, broadcastMethods)
Object.assign(Internal.prototype, economyMethods)
Object.assign(Internal.prototype, userMethods)
Object.assign(Internal.prototype, storeMethods)
Object.assign(Internal.prototype, systemMethods)
export { Internal } from './internal/base.mjs'
