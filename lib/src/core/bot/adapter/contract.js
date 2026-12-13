import { wrapAdapterBot } from "../instance/bot.js";
export async function startAdapter(registry, spec, config, runtime, options = {}) {
    if (!spec || typeof spec.connect !== 'function')
        throw new Error('适配器要有 connect(config, runtime)');
    const platform = String(options.platform || spec.resolvePlatform?.(config) || spec.platform || runtime.platform || '').trim();
    if (!platform)
        throw new Error('适配器要声明 platform');
    let bot;
    let online = false;
    let closed = false;
    const statusChanged = (reason) => {
        if (closed || !bot || runtime.signal?.aborted || registry.get(bot.id, platform) !== bot)
            return;
        const next = bot.status === 'online';
        if (online !== next) {
            online = next;
            if (online)
                registry.emit('online', bot);
            else
                registry.emit('offline', bot, reason || 'disconnected');
        }
        options.statusChanged?.(next ? undefined : reason);
    };
    const connected = await spec.connect(config, { ...runtime, platform, statusChanged });
    try {
        if (options.active && !options.active())
            throw new Error(`适配器 ${platform} 已停止`);
        if (!connected || typeof connected.id !== 'string' || !connected.id) {
            throw new Error(`适配器 ${platform} 的 connect 要返回带 id 的 bot 实例`);
        }
        if (connected.platform !== platform)
            throw new Error(`适配器 ${platform} 返回的 bot.platform 是「${connected.platform}」，两边要一致`);
        bot = options.wrapBot
            ? options.wrapBot(connected, { ...spec, platform })
            : wrapAdapterBot(connected, {
                allowed: () => !closed && !runtime.signal?.aborted,
                log: runtime.log,
                speak: runtime.speak,
                inboundEvents: spec.events,
            });
    }
    catch (error) {
        if (connected)
            await spec.disconnect?.(connected, config);
        throw error;
    }
    registry.add(bot);
    statusChanged();
    const registered = bot;
    return {
        bot,
        async dispose() {
            if (closed)
                return;
            closed = true;
            if (registry.remove(registered) && online)
                registry.emit('offline', registered, 'disconnected');
            try {
                await spec.disconnect?.(connected, config);
            }
            catch (error) {
                runtime.log(`适配器 ${platform} 断开时出错：${String(error?.message ?? error)}`);
            }
        },
    };
}
