import { Schema } from "../../../src/core/config/shape/schema.js";
const provider = 'video.provider';
const option = (value, label) => Schema.const(value).title(label);
const path = (label, hint) => Schema.string().title(label).description(hint);
export const config = Schema.intersect([
    Schema.object({
        [provider]: Schema.union([
            option('local', '本地脚本'),
            option('minimax', 'MiniMax H3'),
            option('custom', '自定义接口'),
        ])
            .title('生成接口')
            .description('可使用本地 video.mjs、MiniMax 云端，或点击「自定义接口」前往「自定义服务」编写脚本接入。'),
    }).description('接口选择'),
    Schema.union([
        Schema.object({
            [provider]: Schema.const('local'),
            'local.video': Schema.boolean()
                .disabled()
                .title('本地脚本状态')
                .description('在「自定义服务」中配置并启用 video.mjs。'),
        }).description('接口选择'),
        Schema.object({
            [provider]: Schema.const('minimax'),
            'video.minimax.apiKey': Schema.string()
                .role('secret')
                .title('API Key')
                .description('MiniMax 开放平台的接口密钥，只保存在本机。'),
            'video.minimax.model': Schema.union([
                option('MiniMax-H3', 'H3（质量优先，支持 2K）'),
                option('MiniMax-H3-Highspeed', 'H3 Highspeed（快）'),
                option('MiniMax-H3-Lite', 'H3 Lite（便宜）'),
                option('MiniMax-H3-Max', 'H3 Max（极速，5 秒起）'),
            ]).title('模型'),
            'video.minimax.resolution': Schema.union(['480P', '768P', '2K'])
                .title('分辨率')
                .description('只有 H3 支持 2K。'),
            'video.minimax.duration': Schema.natural()
                .min(4)
                .max(15)
                .title('默认时长（秒）')
                .description('H3 Max 从 5 秒起。'),
            'video.minimax.ratio': Schema.union([
                '16:9',
                '9:16',
                '4:3',
                '3:4',
                '1:1',
                '21:9',
                'adaptive',
            ]).title('画面比例'),
            'video.minimax.baseUrl': path('服务地址', '国内使用 api.minimax.cn，海外账号使用 api.minimax.io。'),
        }).description('MiniMax'),
        Schema.object({
            [provider]: Schema.const('custom'),
        }).description('自定义接口'),
    ]),
    Schema.object({
        'video.confirm': Schema.boolean()
            .title('生成前先确认')
            .description('对方回复「确认」后才开始生成，适合按秒计费的接口。'),
        'video.enhance': Schema.boolean()
            .title('提示词扩写')
            .description('让模型补充分镜、主体、光线与画面风格。'),
        'video.selfView': Schema.boolean()
            .title('生成后抽帧自检')
            .description('抽取 4 帧分析画面，供后续聊天参考。'),
        'local.videoTimeoutMin': Schema.natural()
            .min(1)
            .max(120)
            .title('最长等多久（分钟）')
            .description('三种接口共用此上限。'),
    }).description('生成设置'),
]);
