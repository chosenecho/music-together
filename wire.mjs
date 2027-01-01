import {createTypertRemoteInfo} from '@deepseek-ai/dsh-typert-protocol/remote-info'
import {z} from 'zod'

const body={mode:'strict',typeSymbol:'string',create:()=>z.string(),jsonSchema:{type:'string'}}
const exchange={
  service:'musicTogether',invocation:{kind:'direct'},description:'Local music panel',
  parameters:[{name:'body',source:'json',codec:body,strictCodec:body}],result:body,
  sourceLocation:{file:'index.mjs',line:1,column:1}
}
export const remote=createTypertRemoteInfo({package:'dsh-music-together',methods:{'musicTogether/exchange':exchange}},z)
export const TYPERT={package:'dsh-music-together',face:'host',schemas:[],events:[],objects:[],
  get invocations(){return remote.descriptors},model:{services:[],events:[],objects:[]}}
