export const legacyOneBot = 'adapter-qq-onebot-v11'
export const oneBotModule = 'adapter-onebot'
export const notRainMeowOneBotModule = 'adapter-onebot-notrainmeow'

export function oneBotAccountId(instance: string, legacyInstances?: string[]) {
  if (instance.split('@')[0] === oneBotModule && legacyInstances?.includes(instance))
    return legacyOneBot + instance.slice(oneBotModule.length)
  return instance
}
