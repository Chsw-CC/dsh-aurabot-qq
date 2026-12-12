import { createInterface } from 'node:readline'
import { join } from 'node:path'

export const root = join(process.cwd(), 'plugins')

export async function prompt(run) {
  const input = createInterface({ input: process.stdin, output: process.stdout })
  const lines = input[Symbol.asyncIterator]()
  async function ask(label, fallback = '') {
    process.stdout.write(label + (fallback ? ' [' + fallback + ']' : '') + ' ')
    const { value, done } = await lines.next()
    if (done) throw new Error('已取消操作')
    return value.trim() || fallback
  }
  try {
    await run(ask)
  } catch (error) {
    console.error('\n' + error.message)
    process.exitCode = 1
  } finally {
    input.close()
  }
}
