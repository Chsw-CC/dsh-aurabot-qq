import { inheritBlocks, inheritBatches, inheritPrompt, inheritInput, parseInherit, applyInherit, } from "./store/inherit.js";
import { selfName } from "../../../../src/persona/personas.js";
import { isSelfFact, similarity, sameFact } from "./query/query.js";
export function createImport(deps) {
    const { hintCache, load, save, remembers, rememberedItem, add, generate, getConfig, selfIds } = deps;
    async function importCandidates(text) {
        const src = String(text || '').trim();
        if (!src)
            return [];
        const chunks = [];
        for (let i = 0; i < src.length && chunks.length < 6; i += 5000)
            chunks.push(src.slice(i, i + 5000));
        const out = [];
        for (const part of chunks) {
            const r = await generate({
                module: 'memory',
                usageTask: '导入旧记忆',
                cfg: getConfig(),
                system: `你帮一个叫「${selfName(getConfig())}」的聊天角色从旧档案（设定、聊天笔记、以前的记忆文件）里挑出值得长期记住的事：别人的名字/称呼、喜好、身份、约定、重要经历、和她的关系。不要记她自己的人设和外貌（那些在人格里），不要记无关的说明文字。每条一句话、主语写清楚。只输出 JSON 数组，例如 [{"text":"小明喜欢吃辣","about":"小明","importance":0.6}]。`,
                text: part,
                maxTokens: 2500,
                temperature: 0.2,
            });
            const m = String(r).match(/\[[\s\S]*\]/);
            try {
                for (const x of m ? JSON.parse(m[0]) : [])
                    if (x && x.text && !isSelfFact(x, getConfig(), selfIds()))
                        out.push({
                            text: String(x.text).slice(0, 200),
                            aboutName: String(x.about || ''),
                            importance: Math.max(0, Math.min(1, Number(x.importance) || 0.5)),
                        });
            }
            catch (error) { }
        }
        const have = load().items;
        const uniq = [];
        for (const c of out)
            if (!have.some((m) => sameFact(m.text, c.text)) &&
                !uniq.some((u) => sameFact(u.text, c.text)))
                uniq.push(c);
        return uniq.slice(0, 80);
    }
    function importCommit(items) {
        let n = 0;
        for (const c of items || []) {
            if (!c || isSelfFact(c, getConfig(), selfIds()))
                continue;
            if (add({
                text: c.text,
                aboutName: c.aboutName || '',
                importance: c.importance ?? 0.5,
                source: 'import',
            }).id)
                n++;
        }
        return n;
    }
    function inheritPlan() {
        return inheritBatches(inheritBlocks(load(), {
            keepItem: (m) => rememberedItem(m),
            keepPerson: (qq) => remembers(qq),
        }));
    }
    async function inheritBatch(batch, names) {
        if (batch.kind === 'diary')
            return batch.records.map((r) => ({
                id: r.id,
                text: r.text,
                op: 'keep',
                next: r.text,
                reason: '日记是当时发出去的原文，不改',
            }));
        const out = await generate({
            module: 'memory',
            usageTask: '继承记忆',
            cfg: getConfig(),
            system: inheritPrompt(batch.kind, names),
            text: inheritInput(batch.records),
            maxTokens: 8000,
            temperature: 0.2,
        });
        return parseInherit(out, batch.records);
    }
    function inheritCommit(source, picks, from) {
        const { state, added, skipped } = applyInherit(load(), source, picks, {
            from,
            same: (a, b) => similarity(a, b) >= 0.6,
        });
        save(state);
        hintCache.tail = hintCache.cross = null;
        return {
            ok: true,
            added,
            skipped,
            message: `继承了 ${added} 条` + (skipped ? `，${skipped} 条已经有了没再存` : ''),
        };
    }
    return { importCandidates, importCommit, inheritPlan, inheritBatch, inheritCommit };
}
