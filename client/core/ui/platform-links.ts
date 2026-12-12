const platformHomepages: Record<string, string> = {
  qq: 'https://im.qq.com/',
  telegram: 'https://telegram.org/',
  discord: 'https://discord.com/',
  satori: 'https://satori.chat/',
  yunhu: 'https://www.yhchat.com/',
  iirose: 'https://iirose.com/',
  bilibili: 'https://www.bilibili.com/',
}

export function platformHomepage(id: string) {
  return platformHomepages[id] || ''
}
