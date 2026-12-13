import { schemaToJSONSchema, validateSchema } from "../config/shape/schema.js";
import { defineTool as buildTool } from "../../tools/index.js";
export function defineTool(spec) {
    if (spec.args.type !== 'object')
        throw new TypeError('工具参数必须使用 Schema.object');
    const parameters = schemaToJSONSchema(spec.args);
    return buildTool({
        name: spec.name,
        always: spec.always,
        outputSchema: spec.outputSchema,
        description: spec.description,
        properties: parameters.properties,
        required: parameters.required,
        async execute(input) {
            const result = validateSchema(spec.args, input);
            if (!result.ok)
                throw new TypeError(result.error);
            return spec.run(result.value);
        },
        render: (_args, value) => [
            { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) },
        ],
    });
}
export const toolService = {
    forPlugin(register) {
        return { define: (tool) => register(tool, [tool.name]) };
    },
};
