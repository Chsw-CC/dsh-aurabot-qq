import { createGroupScenes } from '../../src/chat/policy/rules/group-scene.ts'

// Construct an actual routing decision for policy tests. Only the receipt is optional.
export function groupScene(message = {}, previousBotTargets) {
  const scenes = createGroupScenes()
  if (previousBotTargets) {
    scenes.deliver('room', {
      at: 1000,
      messageIds: ['reply'],
      participants: previousBotTargets,
      text: '我刚说完。',
    })
  }
  return scenes.observe('room', { at: 2000, mid: 'in', uid: '甲', text: '嗯？', ...message })
}
