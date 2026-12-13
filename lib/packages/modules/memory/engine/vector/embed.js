import { buildTokenizer } from "../../../../../src/core/llm/wordpiece.js";
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export function createEmbedder(assetsDir) {
    let tokenizer = null;
    let session = null;
    let loading = null;
    let dim = 512;
    let failed = '';
    function probe() {
        if (failed)
            return failed;
        try {
            require('onnxruntime-node');
            return '';
        }
        catch (error) {
            failed =
                '向量运行时没装好（onnxruntime-node 装不上时联想不可用，记忆仍按关键词检索）：' +
                    error.message;
            return failed;
        }
    }
    function tokenizerOf() {
        if (tokenizer)
            return tokenizer;
        tokenizer = buildTokenizer(readFileSync(join(assetsDir, 'vocab.txt'), 'utf8'));
        return tokenizer;
    }
    async function load() {
        if (session)
            return session;
        if (failed)
            throw new Error(failed);
        if (!loading) {
            loading = (async () => {
                let ort;
                try {
                    ort = require('onnxruntime-node');
                }
                catch (error) {
                    failed = '向量运行时没装好：' + error.message;
                    throw new Error(failed);
                }
                const modelPath = join(assetsDir, 'model_int8.onnx');
                if (!existsSync(modelPath)) {
                    failed = '找不到向量模型：' + modelPath;
                    throw new Error(failed);
                }
                session = await ort.InferenceSession.create(modelPath, {
                    intraOpNumThreads: 2,
                    graphOptimizationLevel: 'all',
                });
                session._ort = ort;
                return session;
            })();
        }
        return loading;
    }
    async function embed(text) {
        const s = await load();
        const ort = s._ort;
        const ids = tokenizerOf()(text);
        const big = (arr) => new ort.Tensor('int64', BigInt64Array.from(arr, (v) => BigInt(v)), [1, arr.length]);
        const out = await s.run({
            input_ids: big(ids),
            attention_mask: big(ids.map(() => 1)),
            token_type_ids: big(ids.map(() => 0)),
        });
        const first = out[Object.keys(out)[0]];
        const v = Float32Array.from(first.data);
        const dims = Array.isArray(first.dims) ? first.dims : [];
        dim = Number(dims[dims.length - 1]) || 512;
        const pooled = new Float32Array(dim);
        let norm = 0;
        for (let d = 0; d < dim; d++) {
            pooled[d] = v[d];
            norm += pooled[d] * pooled[d];
        }
        norm = Math.sqrt(norm) || 1;
        for (let d = 0; d < dim; d++)
            pooled[d] /= norm;
        return pooled;
    }
    return {
        embed,
        probe,
        get error() {
            return failed;
        },
        get dim() {
            return dim;
        },
    };
}
