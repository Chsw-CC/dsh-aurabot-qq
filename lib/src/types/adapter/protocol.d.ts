import type { BotLike, Channel, Guild, GuildMember, Message, User } from './bot.ts';
export interface Login {
    sn?: number;
    adapter?: string;
    features?: string[];
    platform: string;
    user: User;
    status: 0 | 1 | 2 | 3 | 4;
}
export interface Page<T> {
    data: T[];
    next?: string;
}
export interface GuildRole {
    id: string;
    name?: string;
}
export type NativeOptions = {
    timeoutMs?: number;
};
export type NativeMethod = <T = any>(params?: Record<string, unknown>, options?: NativeOptions) => Promise<T>;
export interface NativeApi {
    <T = any>(action: string, params?: Record<string, unknown>, options?: NativeOptions): Promise<T>;
    [action: string]: NativeMethod;
}
export interface ProtocolMethods {
    supportsEvent(event: string): boolean | undefined;
    supportsApi(method: string): boolean;
    getLogin(): Promise<Login>;
    editMessage(channelId: string, messageId: string, content: unknown): Promise<void>;
    handleFriendRequest(messageId: string, approve: boolean, comment?: string): Promise<void>;
    handleGuildMemberRequest(messageId: string, approve: boolean, comment?: string): Promise<void>;
    handleGuildRequest(messageId: string, approve: boolean, comment?: string): Promise<void>;
    getGuildMember(guildId: string, userId: string): Promise<GuildMember>;
    getGuildMemberList(guildId: string, next?: string): Promise<Page<GuildMember>>;
    kickGuildMember(guildId: string, userId: string, permanent?: boolean): Promise<void>;
    muteGuildMember(guildId: string, userId: string, duration: number, reason?: string): Promise<void>;
    createDirectChannel(userId: string): Promise<Channel>;
    createChannel(guildId: string, data: Partial<Channel>): Promise<Channel>;
    updateChannel(channelId: string, data: Partial<Channel>): Promise<void>;
    deleteChannel(channelId: string): Promise<void>;
    getGuildRoleList(guildId: string, next?: string): Promise<Page<GuildRole>>;
    createGuildRole(guildId: string, data: Partial<GuildRole>): Promise<GuildRole>;
    updateGuildRole(guildId: string, roleId: string, data: Partial<GuildRole>): Promise<void>;
    deleteGuildRole(guildId: string, roleId: string): Promise<void>;
    setGuildMemberRole(guildId: string, userId: string, roleId: string): Promise<void>;
    unsetGuildMemberRole(guildId: string, userId: string, roleId: string): Promise<void>;
    clearReaction(channelId: string, messageId: string, emoji?: string): Promise<void>;
    getReactionList(channelId: string, messageId: string, emoji: string, next?: string): Promise<Page<User>>;
    getFriendPage(next?: string): Promise<Page<User>>;
    getGuildPage(next?: string): Promise<Page<Guild>>;
    getChannelPage(guildId: string, next?: string): Promise<Page<Channel>>;
    getFriendIter(): AsyncIterable<User>;
    getGuildIter(): AsyncIterable<Guild>;
    getChannelIter(guildId: string): AsyncIterable<Channel>;
    getGuildMemberIter(guildId: string): AsyncIterable<GuildMember>;
    getGuildRoleIter(guildId: string): AsyncIterable<GuildRole>;
    getReactionIter(channelId: string, messageId: string, emoji: string): AsyncIterable<User>;
    getMessageIter(channelId: string): AsyncIterable<Message>;
    broadcast(channels: readonly string[], content: unknown, delay?: number): Promise<string[]>;
}
export type ConnectedBot = BotLike & ProtocolMethods & {
    internal: NativeApi;
    readonly sid: `${string}:${string}`;
    readonly userId: string;
    readonly user: Readonly<User>;
    readonly name?: string;
    readonly nick?: string;
    readonly avatar?: string;
    readonly isActive: boolean;
};
type RequiredAdapterFields = 'id' | 'platform' | 'selfId' | 'status' | 'supports' | 'sendMessage' | 'sendPrivateMessage';
export type AdapterBot = Pick<BotLike, RequiredAdapterFields> & Partial<Omit<BotLike, RequiredAdapterFields | 'internal'> & ProtocolMethods> & Partial<Pick<ConnectedBot, 'user' | 'name' | 'nick' | 'avatar'>> & {
    internal?: BotLike['internal'] | Record<string, NativeMethod>;
};
export {};
