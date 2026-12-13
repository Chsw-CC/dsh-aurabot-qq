export class RegistrationConflict extends Error {
    owner;
    constructor(category, registeredName, owner, contender) {
        super('开启失败：' +
            category +
            '「' +
            registeredName +
            '」已由「' +
            owner +
            '」注册，与「' +
            contender +
            '」的配置冲突。请修改注册名称或联系插件维护者。');
        this.owner = owner;
    }
}
