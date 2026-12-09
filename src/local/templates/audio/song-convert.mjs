import { spawn } from 'node:child_process'

const PYTHON = 'D:/RVC/runtime/python.exe'
const PROJECT = 'D:/RVC'

export default async function convert({ input, output, pitch, voiceFile, indexFile, log }) {
  const args = [
    'tools/infer_cli.py',
    '--input_path',
    input,
    '--opt_path',
    output,
    '--f0up_key',
    String(pitch),
    '--model_name',
    voiceFile,
    '--index_path',
    indexFile || '',
    '--f0method',
    'rmvpe',
  ]
  await new Promise((resolve, reject) => {
    const child = spawn(PYTHON, args, { cwd: PROJECT, windowsHide: true })
    let tail = ''
    child.stdout.on('data', (b) => {
      tail = (tail + b).slice(-2000)
    })
    child.stderr.on('data', (b) => {
      tail = (tail + b).slice(-2000)
    })
    child.on('error', reject)
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`推理失败（退出码 ${code}）：${tail.slice(-300)}`)),
    )
  })
  log.info('本地换声完成')
  return output
}
