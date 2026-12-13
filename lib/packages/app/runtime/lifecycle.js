export function lifecycle(warn) {
    const services = [];
    const exits = [];
    const register = (start, name = '后台服务') => {
        services.push({ start, name });
    };
    const stop = () => {
        const pending = [];
        for (const release of exits.splice(0).reverse()) {
            try {
                pending.push(Promise.resolve(release()).catch((e) => warn('释放运行资源失败', e)));
            }
            catch (e) {
                warn('释放运行资源失败', e);
            }
        }
        return Promise.all(pending);
    };
    function start() {
        if (exits.length)
            throw Error('服务已经启动');
        for (const service of services) {
            try {
                const off = service.start();
                if (typeof off === 'function')
                    exits.push(() => off());
            }
            catch (error) {
                warn(service.name + '启动失败', error);
                throw error;
            }
        }
    }
    return { register, start, stop };
}
