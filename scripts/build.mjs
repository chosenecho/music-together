import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from '../.scratch/node_modules/esbuild/lib/main.js'
import {languages,dictionary} from '../messages.mjs'
const modules=resolve(process.argv[2])
const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n')
if(JSON.parse(read(resolve(modules,'@deepseek-ai/dsh-tools/package.json'))).version!=='0.4.0-rc.2')throw Error('DSH version')
mkdirSync('locale',{recursive:true})
for(const lang of languages){
  const {title,description,tool}=dictionary(lang)
  writeFileSync('locale/'+lang+'.json',JSON.stringify({meta:{title,description},tool},null,2)+'\n')
}
const audioModule=['sound','analysis','processor'].map(id=>read('editor/'+id+'.js')).join('\n;\n')
const code=['const studioModule='+JSON.stringify(audioModule),read('messages.mjs').replaceAll('export ',''),...['engine','app','project','media','sound','analysis','studio-text','studio','desk','frame'].map(id=>read('editor/'+id+'.js'))].join('\n;\n')
const html=read('editor/index.html')
  .replace('<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="studio.css">',()=>`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' blob:; media-src blob:"><style>${read('editor/style.css')}\n${read('editor/studio.css')}</style>`)
  .replace(/<script src=.*<\/script>/,()=>'<script>(()=>{\n'+code.replaceAll('</script','<\\/script')+'\n})()</script>')
const {outputFiles}=await build({entryPoints:['client.mjs'],nodePaths:[modules],format:'iife',globalName:'MusicPanel',charset:'utf8',target:'es2022',platform:'browser',bundle:true,write:false,minify:true,legalComments:'inline'})
writeFileSync('bundle.js',"window.__ModuleLoader__.load({id:'dsh-music-together',factory(require){\n"+outputFiles[0].text+"\nreturn MusicPanel.start(require,"+JSON.stringify(html)+")\n}})\n")
