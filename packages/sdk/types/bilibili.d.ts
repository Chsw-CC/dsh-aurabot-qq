export interface BilibiliComment {
  bvid: string
  text: string
}

export interface BilibiliDynamic {
  text?: string
  images?: readonly Blob[]
}

export type BilibiliVideoSubmission = {
  file: Blob
  fileName: string
  title: string
  tid: number
  tags: readonly string[]
  description?: string
} & ({ copyright: 1 } | { copyright: 2; source: string })

export interface BilibiliFeedUpdate {
  sourceProfile?: string
  accountUid: string
  dynamicId: string
  authorUid: string
  authorName: string
  publishedAt: number
  type: string
  text: string
  images: string[]
}

export interface BilibiliAccount {
  dynamics: {
    watch(): () => void
    remove(dynamicId: string): Promise<void>
    publish(input: BilibiliDynamic): Promise<{ dynamicId: string }>
  }
  videos: {
    submit(input: BilibiliVideoSubmission): Promise<{ aid: string; bvid: string }>
  }
  messages: {
    sendText(to: string, text: string): Promise<string>
    sendImage(to: string, image: Blob): Promise<string>
    recall(to: string, messageId: string): Promise<string>
  }
  comments: {
    create(input: BilibiliComment): Promise<{ rpid: string }>
    reply(
      input: BilibiliComment & { rootRpid: string; parentRpid: string },
    ): Promise<{ rpid: string }>
  }
  internal<T = unknown>(action: string, params?: Record<string, unknown>): Promise<T>
}

export interface BilibiliService {
  accounts(): string[]
  account(uid: string): BilibiliAccount
}
