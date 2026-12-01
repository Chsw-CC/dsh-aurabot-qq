import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {dataDir} from '../../src/core/store/index.ts'

// Isolated domain tests inject synchronous state. Provider tests use real database services.
export function readMemoryState(dir=dataDir()) {
  const file = join(dir,'memories.json')
  return existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : {items:[]}
}
export function writeMemoryState(dir,state) {
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'memories.json'),JSON.stringify(state))
}
