import { z } from 'zod';
import { CleanerError, MAX_TURNS } from './transcript.js';
import { PROJECTION_KEY, cleanupState, markerOf, planCleanup, previewData } from './context.js';

export const routePath = '/api/dsh-session-context-cleaner';
export const inject = ['connection', 'sessions', 'sessionQuery', 'sessionController', 'agents', 'tokenMeter', 'sessionProjections', 'tools'];
const BODY_LIMIT = 96 * 1024;
const response = (data, status = 200) => Response.json(data, { status, headers: {'cache-control':'no-store','x-content-type-options':'nosniff'} });

async function readBody(request, signal) {
  if (request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase() !== 'application/json') throw new CleanerError('invalid',415);
  if (Number(request.headers.get('content-length')) > BODY_LIMIT) throw new CleanerError('tooLarge',413);
  const reader = request.body?.getReader();
  if (!reader) throw new CleanerError('invalid');
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let text='', bytes=0, done=false;
  const stop=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',stop,{once:true});
  try {
    while (true) {
      signal.throwIfAborted();
      const part=await reader.read();
      if (part.done) {done=true;break;}
      bytes+=part.value.byteLength;
      if(bytes>BODY_LIMIT)throw new CleanerError('tooLarge',413);
      text+=decoder.decode(part.value,{stream:true});
    }
    signal.throwIfAborted();
    return JSON.parse(text+decoder.decode());
  } catch(error) {
    if(signal.aborted||error instanceof CleanerError)throw error;
    throw new CleanerError('invalid');
  } finally {
    signal.removeEventListener('abort',stop);
    if(!done)stop();
    reader.releaseLock();
  }
}
function parse(value) {
  if(!value||Array.isArray(value)||typeof value!=='object'||!['preview','clean'].includes(value.action)||
    typeof value.sessionId!=='string'||!/^[^\u0000-\u001f\u007f/\\]{1,180}$/u.test(value.sessionId)||['.','..'].includes(value.sessionId)) throw new CleanerError('invalid');
  const {action,sessionId}=value;
  if(action==='preview')return {action,sessionId};
  const {cursor,selection,operationId}=value;
  if(!Number.isSafeInteger(cursor)||cursor<0||!Array.isArray(selection)||!selection.length||selection.length>MAX_TURNS||
    new Set(selection).size!==selection.length||selection.some(key=>!Number.isSafeInteger(key)||key<0||key>cursor)||
    typeof operationId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(operationId))throw new CleanerError('invalid');
  return {action,sessionId,cursor,selection,operationId};
}
function assertSource(header) {
  if(header.origin==='subagent')throw new CleanerError('unsupported');
}
const wireSchema=z.object({hiddenRanges:z.array(z.tuple([z.number().int().nonnegative(),z.number().int().nonnegative()])),removedKeys:z.array(z.number().int().nonnegative())});
const empty=Object.freeze({hiddenRanges:[],removedKeys:[]});
export const cleanerProjection = {
  key:PROJECTION_KEY,stateVersion:1,stateSchema:wireSchema,
  init:()=>empty,
  apply(state,event){const source=markerOf(event);return source?{hiddenRanges:source.hiddenRanges,removedKeys:source.removedKeys}:state;},
  wire:{viewSchema:wireSchema,view:state=>state,summary:false},
};
export async function apply(ctx) {
  await ctx.sessionProjections.register(cleanerProjection);
  const pending=new Map();
  const stopping=new AbortController();
  const busy=id=>ctx.agents.get(id)?.status==='running';
  const report=(message,error)=>ctx.logger.warn(message,error);
  async function preview(id,signal) {
    const observation=await ctx.sessionQuery.observeSession(id,{projectionMode:'none',signal});
    try { signal.throwIfAborted();assertSource(observation.header);return previewData(observation.events,busy(id)); }
    finally {observation[Symbol.dispose]();}
  }
  async function clean(input,signal) {
    if(pending.has(input.sessionId))throw new CleanerError('busy',409);
    // The durable marker, rather than a process-local receipt, owns deduplication.
    const task=(async()=>{
      const resolved=await ctx.sessionController.resolveAgent(input.sessionId);
      signal.throwIfAborted();
      if('error' in resolved){
        const code=resolved.error?.code??resolved.error?.rpcError?.code;
        if(['session/not-found','SESSION_NOT_FOUND'].includes(code))throw new CleanerError('notFound',404);
        if(code==='session/writer-held')throw new CleanerError('busy',409);
        throw new CleanerError('hostFailed',409);
      }
      const agent=resolved.agent;
      const session=agent.session;
      assertSource(session.header);
      let admitted=false;
      try {
        return await agent.runMaintenance(async maintenanceSignal=>{
          admitted=true;
          AbortSignal.any([signal,maintenanceSignal,stopping.signal]).throwIfAborted();
          const fingerprint=JSON.stringify([input.sessionId,input.cursor,[...input.selection].sort((a,b)=>a-b)]);
          let marker;
          for(const event of session.snapshotEvents()) {
            const candidate=markerOf(event);
            if(candidate?.operationId===input.operationId)marker=candidate;
          }
          if(marker) {
            if(marker.fingerprint!==fingerprint)throw new CleanerError('invalid',409);
          } else {
            // Use this plugin's declared dependency context, not the loop's scope.
            const plan=planCleanup(session,input,ctx.tokenMeter.measure(session));
            // One synchronous native batch; no model request and no interleaving turn.
            session.append(plan.batch);
            marker=plan.marker;
          }
          try {
            if(!await ctx.sessions.flush(session))throw new Error('No persistence flush listener');
          } catch(error) {
            report('session-context-cleaner: committed context needs durability retry',error);
            return {error:'writeFailed',status:500,sessionId:session.id,committed:true};
          }
          const latest=cleanupState(session.snapshotEvents())??marker;
          return {sessionId:session.id,removed:marker.removed,kept:marker.kept,hiddenRanges:latest.hiddenRanges,contextUpdated:true};
        });
      } catch(error) {
        if(!admitted&&!(error instanceof CleanerError))throw new CleanerError('busy',409);
        throw error;
      }
    })();
    pending.set(input.sessionId,task);
    try{return await task;}finally{pending.delete(input.sessionId);}
  }
  async function run(value,signal) {const input=parse(value);return input.action==='preview'?preview(input.sessionId,signal):clean(input,signal);}
  const tools=ctx.get('tools');
  if(tools)ctx.effect(()=>tools.register({
    name:'session_context_cleaner',
    description:'Session context cleaner 2.0.2. Preview exchanges or clean selected exchanges from the SAME local conversation. Clean updates the durable model context and preserves the session ID; it never creates a copy or sends a prompt. Requires an idle session, exact preview cursor and turn keys, and a fresh UUID v4 operationId. Retry uncertain delivery with the SAME operationId. Old summaries, hidden reasoning and tool output are replaced by an exact role-labelled checkpoint of retained visible messages and attachment references. All exchanges may be selected.',
    parameters:{type:'object',additionalProperties:false,properties:{
      action:{type:'string',enum:['preview','clean']},sessionId:{type:'string',description:'Local ordinary session ID; defaults to the calling session.'},
      cursor:{type:'integer',description:'Exact preview cursor; required for clean.'},selection:{type:'array',items:{type:'integer'},description:'Exact turn keys to remove; required for clean.'},
      operationId:{type:'string',description:'UUID v4 for clean; reuse for an uncertain result.'}},required:['action']},
    output:{schema:{type:'object'},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},
    async execute(args,exec){
      try {const result=await run({...args,sessionId:args?.sessionId??exec.agent?.id},exec.signal);return {ok:!result.error,...result};}
      catch(error){if(error instanceof CleanerError)return {ok:false,error:error.code};if(exec.signal.aborted)return {ok:false,error:'cancelled'};report('session-context-cleaner: tool failed',error);return {ok:false,error:'hostFailed'};}
    },
  }),'session-context-cleaner: operation');
  ctx.effect(()=>ctx.connection.fetch.register({path:routePath,methods:['POST'],requestBody:'streaming',
    async fetch(request){
      const signal=AbortSignal.any([request.signal,stopping.signal]);
      try{
        const site=request.headers.get('sec-fetch-site');
        if(site==='cross-site'||site==='same-site')throw new CleanerError('accessDenied',403);
        const result=await run(await readBody(request,signal),signal);
        return response({ok:!result.error,...result},result.status??200);
      }catch(error){
        if(error instanceof CleanerError)return response({ok:false,error:error.code},error.status);
        if(signal.aborted)return response({ok:false,error:'cancelled'},408);
        if(error?.code==='SESSION_QUERY_SESSION_NOT_FOUND')return response({ok:false,error:'notFound'},404);
        report('session-context-cleaner: operation failed',error);
        return response({ok:false,error:'hostFailed'},500);
      }
    },
  }),'session-context-cleaner: owner-only route');
  ctx.effect(()=>async()=>{stopping.abort();await Promise.allSettled(pending.values());},'session-context-cleaner: drain maintenance');
}
