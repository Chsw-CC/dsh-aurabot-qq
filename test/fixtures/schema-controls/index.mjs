import { Schema } from '@aurabot/plugin-api'

export const name = '配置控件验收'
export const config = Schema.intersect([
  Schema.object({
    title: Schema.string().title('标题').pattern(/\S/).default('示例'),
    notes: Schema.string()
      .role('textarea', { rows: [2, 5] })
      .title('说明'),
    token: Schema.string().role('secret').title('密钥'),
    home: Schema.string().role('link').title('链接'),
    color: Schema.string().role('color').title('颜色').default('#448855'),
    clock: Schema.string().role('time').title('时刻').default('09:30'),
    date: Schema.date().title('日期时间'),
    showDetail: Schema.boolean().title('显示附加设置').default(false),
    detail: Schema.string().visibleWhen('showDetail').title('附加设置'),
    count: Schema.natural().max(10).title('数量').default(2),
    ratio: Schema.percent().step(0.05).role('slider').title('比例').default(0.5),
    locked: Schema.string().disabled().default('只读').title('锁定'),
    hidden: Schema.boolean().hidden(),
    mode: Schema.union(['simple', 'advanced']).role('radio').default('simple').title('模式'),
    choice: Schema.union([
      Schema.const('a'),
      Schema.const('b'),
      Schema.const('c').disabled(),
    ]).title('选项'),
  }).description('基础控件'),
  Schema.union([
    Schema.object({ mode: Schema.const('simple').required() }),
    Schema.object({
      mode: Schema.const('advanced').required(),
      threshold: Schema.number().default(5).title('高级阈值'),
    }),
  ]),
  Schema.object({
    file: Schema.path({ filters: ['.txt', 'directory'], allowCreate: true }).title('示例文件'),
    audio: Schema.path({ filters: ['.wav'] }).title('参考音频'),
    flags: Schema.bitset({ 读: 1, 写: 2 }).default(1).title('标志位'),
    colors: Schema.array(Schema.union(['红', '绿', '蓝']))
      .role('select')
      .title('多选'),
    tags: Schema.array(Schema.union(['甲', '乙']))
      .role('checkbox')
      .title('标签'),
    lines: Schema.array(String).title('列表'),
    rows: Schema.array(Schema.object({ text: String, amount: Number }))
      .role('table')
      .title('表格'),
    pair: Schema.tuple([Schema.string(), Schema.number()]).title('元组'),
    aliases: Schema.dict(String).role('table').title('字典'),
    nested: Schema.object({ note: Schema.string().title('备注') })
      .collapse()
      .title('折叠对象'),
    variant: Schema.union([Number, String]).title('联合类型'),
    compatible: Schema.union([Schema.array(String), Schema.transform(String, (v) => [v])]).title(
      '兼容旧字符串',
    ),
    computed: Schema.computed(Number).default(0).title('条件值'),
  }).description('组合控件'),
])

export function apply() {}
