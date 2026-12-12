import { Internal } from './internal/base.ts'
import { roomMethods } from './internal/room.ts'
import { adminMethods } from './internal/admin.ts'
import { mediaMethods } from './internal/media.ts'
import { broadcastMethods } from './internal/broadcast.ts'
import { economyMethods } from './internal/economy.ts'
import { userMethods } from './internal/user.ts'
import { storeMethods } from './internal/store.ts'
import { systemMethods } from './internal/system.ts'
Object.assign(Internal.prototype, roomMethods)
Object.assign(Internal.prototype, adminMethods)
Object.assign(Internal.prototype, mediaMethods)
Object.assign(Internal.prototype, broadcastMethods)
Object.assign(Internal.prototype, economyMethods)
Object.assign(Internal.prototype, userMethods)
Object.assign(Internal.prototype, storeMethods)
Object.assign(Internal.prototype, systemMethods)
export { Internal } from './internal/base.ts'
