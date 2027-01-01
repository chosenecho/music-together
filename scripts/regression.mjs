import {run} from 'node:test'
import {mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {basename} from 'node:path'
const json=path=>JSON.parse(readFileSync(path,'utf8'))
const pkg=json('package.json'),base=json('tests/regression/baseline.json')
const cases=[],steps={syntax:0,tests:0}
mkdirSync('.regression',{recursive:true})
for(const file of readdirSync('.').filter(f=>f.endsWith('.mjs'))){
  try{execFileSync(process.execPath,['--check',file])}catch{steps.syntax=1}
}
const files=readdirSync('tests').filter(f=>f.endsWith('.test.mjs')).map(f=>'tests/'+f)
for await(const {type,data} of run({files})){
  if(!['test:pass','test:fail'].includes(type))continue
  const status=data.skip||data.todo?'SKIP':type==='test:pass'?'PASS':'FAIL'
  cases.push({file:basename(data.file),name:data.name,status})
  console.log(status,data.name)
  if(status!=='PASS'){steps.tests=1;console.error(data.details.error)}
}
const expected=Object.entries(base.cases).flatMap(([file,names])=>names.map(name=>file+'/'+name))
const actual=cases.map(c=>c.file+'/'+c.name)
const missing=expected.filter(k=>!actual.includes(k)),extra=actual.filter(k=>!expected.includes(k))
const delta={missing:missing.length,extra:extra.length,duplicates:actual.length-new Set(actual).size+expected.length-new Set(expected).size,identity:Number(base.package!==pkg.name)}
const status=cases.length&&!Object.values({...steps,...delta}).some(Boolean)?'PASS':'FAIL'
const report={package:pkg.name,version:pkg.version,platform:process.platform,node:process.version,command:'npm run regression',status,steps,delta,cases,missing,extra}
writeFileSync('.regression/report.json',JSON.stringify(report,null,2)+'\n')
console.log(status,cases.length,delta,missing,extra)
if(status!=='PASS')process.exitCode=1
