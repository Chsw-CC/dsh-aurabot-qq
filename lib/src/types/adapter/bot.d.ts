import type { Element } from '../core/element.ts';
import type { TargetType } from '../core/target.ts';
export type BotStatus = 'registered' | 'connecting' | 'online' | 'offline' | 'error';
export type Capability = 'text' | 'at' | 'sharp' | 'emoji' | 'button' | 'a' | 'br' | 'p' | 'b' | 'i' | 'u' | 's' | 'spl' | 'code' | 'sup' | 'sub' | 'face' | 'image' | 'voice' | 'video' | 'file' | 'forward' | 'markdown' | 'html' | 'satori' | 'quote' | `${string}:${string}` | 'reaction';
export interface SendOptions {
    sourceUserId?: string;
    signal?: AbortSignal;
    proactive?: boolean;
    proactiveCause?: string;
    replyTo?: string;
    timeoutMs?: number;
}
export interface User {
    id: string;
    name?: string;
    nick?: string;
    avatar?: string;
    isBot?: boolean;
    raw?: unknown;
}
export interface Guild {
    id: string;
    name?: string;
    avatar?: string;
    raw?: unknown;
}
export type ChannelType = 'text' | 'voice' | 'category' | 'direct';
export interface Channel {
    id: string;
    type: ChannelType;
    name?: string;
    guildId?: string;
    parentId?: string;
    raw?: unknown;
}
export interface GuildMember {
    user: User;
    nick?: string;
    roles?: string[];
    joinedAt?: number;
    raw?: unknown;
}
export interface Message {
    userName?: string;
    channelType?: 'private' | 'group' | 'channel';
    id: string;
    channelId: string;
    userId: string;
    content: string;
    elements?: Element[];
    createdAt?: number;
    raw?: unknown;
}
export interface MessagePage {
    data: Message[];
    prev?: string;
    next?: string;
}
export interface MessageQuery {
    direction?: 'before' | 'after' | 'around';
    address?: 'channel' | 'user';
    channelType?: Message['channelType'];
    limit?: number;
    next?: string;
    order?: 'asc' | 'desc';
}
export interface FileRef {
    name: string;
    id?: string;
    url?: string;
    extra?: Record<string, unknown>;
}
export interface ReplyElementSpec {
    readonly description: string;
    readonly example: string;
    readonly attributes?: Readonly<Record<string, string>>;
    readonly body?: string;
}
export type ReplyElements = Readonly<Record<string, ReplyElementSpec>>;
export interface BotLike {
    readonly replyElements?: ReplyElements;
    readonly replyConstraints?: string;
    readonly reactionFormat?: 'qq-face' | 'emoji';
    readonly protocol?: string;
    readonly nativeActions?: readonly string[];
    readonly id: string;
    readonly platform: string;
    readonly selfId: string;
    readonly status: BotStatus;
    supports(capability: Capability, type?: TargetType): boolean;
    sendMessage(channelId: string, content: unknown, options?: SendOptions): Promise<unknown>;
    sendPrivateMessage(userId: string, content: unknown, options?: SendOptions): Promise<unknown>;
    getSelfId(): string;
    getSelf(): Promise<User>;
    getUser(userId: string): Promise<User>;
    getFriendList(): Promise<User[]>;
    getGuild(guildId: string): Promise<Guild>;
    getGuildList(): Promise<Guild[]>;
    getUserList(guildId: string): Promise<GuildMember[]>;
    getChannel(channelId: string, type?: Message['channelType']): Promise<Channel>;
    getChannelList(guildId: string): Promise<Channel[]>;
    getMessage(channelId: string, messageId: string): Promise<Message>;
    getMessagePage(channelId: string, query?: MessageQuery): Promise<MessagePage>;
    getMessageList(channelId: string, query?: MessageQuery): Promise<Message[]>;
    deleteMessage(channelId: string, messageId: string | readonly string[]): Promise<void>;
    updateMessage(channelId: string, messageId: string, content: unknown): Promise<Message>;
    _request?<T = any>(action: string, params?: Record<string, unknown>, options?: {
        timeoutMs?: number;
    }): Promise<T>;
    internal<T = any>(action: string, params?: Record<string, unknown>, options?: {
        timeoutMs?: number;
    }): Promise<T>;
    createReaction(channelId: string, messageId: string, emoji: string, channelType?: 'private' | 'group'): Promise<void>;
    deleteReaction(channelId: string, messageId: string, emoji: string): Promise<void>;
    sendTyping(channelId: string, type?: Message['channelType']): Promise<void>;
    getFileUrl(channelId: string, file: FileRef, type?: Message['channelType']): Promise<string>;
}
export interface BotEvents {
    online: (bot: BotLike) => void;
    offline: (bot: BotLike, reason?: string) => void;
    error: (bot: BotLike, error: Error) => void;
}
type PluginBot = import('./protocol.ts').ConnectedBot;
export type BotsAccessor = PluginBot[] & {
    [sid: `${string}:${string}`]: PluginBot | undefined;
    get(id: string, platform?: string): PluginBot | undefined;
    list(): PluginBot[];
};
export {};
