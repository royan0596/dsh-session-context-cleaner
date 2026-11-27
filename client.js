window.__ModuleLoader__.load({
  id: '@local/dsh-session-context-cleaner',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'session-context-cleaner';
    const zh = {
      entry:'清理上下文',title:'选择要清理的问答',intro:'多选需要移除的轮次，清理后直接在当前会话继续。会话 ID、工作区和输入草稿保持不变。',
      search:'搜索提问、回复或轮次',loading:'正在读取会话…',refresh:'重新读取',clear:'清空选择',selectPage:'选择本页',
      number:'第 {n} 轮',noPrompt:'仅附件或空提问',noAnswer:'没有可见回复',selected:'已选 {n} 轮',keep:'保留 {n} 轮',
      prev:'上一页',next:'下一页',page:'第 {n} / {total} 页',none:'没有匹配的问答',empty:'当前会话没有可清理的问答。',
      cancel:'取消',review:'核对选择',back:'返回选择',clean:'清理所选',cleaning:'正在清理并更新当前会话上下文…',
      confirmTitle:'清理所选问答',confirm:'所选轮次将从聊天正文移除，并退出后续模型上下文。为避免旧摘要带回这些内容，上下文将按剩余可见问答和附件引用重建，移除旧摘要、隐藏推理及工具结果。',
      source:'原始事件日志保留审计记录；其余正文中已复述的内容仍会保留，外部记忆插件的数据不随本次清理删除。',
      saved:'当前会话上下文已更新',continue:'继续当前会话',cleaned:'已清理 {removed} 轮，保留 {kept} 轮。下一次提问使用更新后的上下文。',
      close:'关闭',attachment:'附件 {n}',sourceBusy:'会话正在生成。可以预选，生成结束后点「重新读取」再确认。',
      allSelected:'已选择全部问答。清理后仍停留在当前会话，可从空白问答上下文继续。',network:'连接中断。若已点击清理，请使用同一按钮重试，恢复本次操作的结果。',
      stale:'会话内容已变化。请重新读取并再次选择。',busy:'会话正在生成或清理中，请稍后重新读取。',invalid:'这次选择无效，请重新读取会话。',tooLarge:'会话超过本插件的单次处理上限。',
      unsupported:'此入口支持普通会话，子代理会话请回到主会话处理。',cancelled:'操作已停止，请重新读取。',accessDenied:'此操作只向当前 DSH 所有者开放。',notFound:'此会话已不可用。',
      hostFailed:'读取或清理失败，请重新读取；详细原因已记入 DSH 日志。',
      writeFailed:'上下文变更已提交，但持久化确认失败。请点「清理所选」重试保存；本次操作会按原操作 ID 恢复，不重复清理。',
      history:'问答摘要',reviewList:'将清理的轮次',
    };
    const en = {
      entry:'Clean context',title:'Select exchanges to clean',intro:'Select exchanges to remove, then continue in this conversation. Its session ID, workspace and draft stay unchanged.',
      search:'Search questions, replies, or exchange numbers',loading:'Reading conversation…',refresh:'Reload history',clear:'Clear selection',selectPage:'Select this page',
      number:'Exchange {n}',noPrompt:'Attachment-only or empty question',noAnswer:'No visible reply',selected:'{n} selected',keep:'{n} retained',
      prev:'Previous',next:'Next',page:'Page {n} of {total}',none:'No matching exchanges',empty:'There are no exchanges to clean.',
      cancel:'Cancel',review:'Review selection',back:'Back to selection',clean:'Clean selected',cleaning:'Cleaning and updating this conversation’s context…',
      confirmTitle:'Clean selected exchanges',confirm:'Selected exchanges leave the chat body and future model context. To prevent old summaries from restoring them, context is rebuilt from retained visible messages and attachment references, without old summaries, hidden reasoning or tool results.',
      source:'Original events remain as audit records. Repeated content in retained messages remains; external memory-plugin data is not deleted by this action.',
      saved:'This conversation’s context is updated',continue:'Continue this conversation',cleaned:'{removed} exchanges cleaned, {kept} retained. Your next question uses the updated context.',
      close:'Close',attachment:'{n} attachments',sourceBusy:'Generation is running. You can preselect now; reload history when it finishes.',
      allSelected:'All exchanges are selected. You will stay in this conversation and continue with an empty exchange history.',network:'Connection interrupted. Retry the same clean action to recover this operation’s result.',
      stale:'The conversation changed. Reload history and select again.',busy:'Generation or cleaning is running. Reload shortly.',invalid:'Invalid selection. Reload the conversation.',tooLarge:'This conversation exceeds the plugin’s processing limit.',
      unsupported:'This action supports ordinary conversations, not subagent conversations.',cancelled:'The operation stopped. Reload history.',accessDenied:'Only the DSH owner can perform this action.',notFound:'This conversation is unavailable.',
      hostFailed:'Reading or cleaning failed. Reload history; DSH logs contain the details.',
      writeFailed:'Context changes committed, but durability confirmation failed. Retry Clean selected to save the same operation without cleaning twice.',
      history:'Exchange summaries',reviewList:'Exchanges to clean',
    };
    const css = `
.scc-entry,.scc-button{font:inherit;cursor:pointer;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);padding:8px 12px;min-height:36px;line-height:1.3}
.scc-entry{display:inline-flex;align-items:center;gap:6px;background:transparent;border-color:transparent;font-size:12px;padding:5px 7px;min-height:30px}
.scc-entry:hover,.scc-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.scc-entry svg{flex:none}.scc-button:disabled{opacity:.48;cursor:default}
.scc-entry:focus-visible,.scc-dialog button:focus-visible,.scc-dialog input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:3px}
.scc-dialog{box-sizing:border-box;width:min(760px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 40px);padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);font:inherit;box-shadow:0 16px 48px color-mix(in srgb,var(--dsw-alias-label-primary) 15%,transparent);overflow:hidden}
.scc-dialog::backdrop{background:color-mix(in srgb,var(--dsw-alias-label-primary) 24%,transparent)}
.scc-layout{display:flex;flex-direction:column;max-height:calc(100dvh - 42px)}
.scc-head{padding:22px 24px 16px}.scc-head h2{font-family:inherit;font-weight:600;font-size:19px;line-height:1.35;margin:0 0 9px}.scc-head p{margin:0;font-size:13px;line-height:1.65;color:var(--dsw-alias-label-secondary);max-width:70ch}
.scc-toolbar{padding:0 24px 14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.scc-search{flex:1;min-width:200px;font:inherit;font-size:13px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-base);color:inherit;padding:10px 12px;caret-color:var(--dsw-alias-brand-primary)}
.scc-scroll{overflow-y:auto;overscroll-behavior:contain;scrollbar-color:var(--dsw-alias-border-l2) transparent;min-height:100px;padding:0 24px 4px}
.scc-list{margin:0;padding:0;list-style:none}.scc-row{border-top:1px solid var(--dsw-alias-border-l1)}
.scc-choice{display:flex;gap:12px;align-items:flex-start;padding:14px 8px;cursor:pointer;border-radius:6px}.scc-choice:hover{background:var(--dsw-alias-bg-layer-1)}.scc-choice[data-selected=true]{background:var(--dsw-alias-bg-layer-2)}
.scc-choice input{width:18px;height:18px;margin:3px 0 0;flex:none;accent-color:var(--dsw-alias-brand-primary)}.scc-exchange{min-width:0;flex:1}
.scc-meta{display:flex;gap:12px;align-items:center;justify-content:space-between;font-size:12px;color:var(--dsw-alias-label-secondary);margin-bottom:5px;line-height:1.5}.scc-prompt{font-size:14px;line-height:1.5;font-weight:600;overflow-wrap:anywhere}.scc-answer{font-size:13px;color:var(--dsw-alias-label-secondary);line-height:1.6;margin:5px 0 0;overflow-wrap:anywhere;white-space:pre-wrap}
.scc-note{font-size:12px;line-height:1.65;margin:12px 24px 16px;color:var(--dsw-alias-label-secondary)}
.scc-status{font-size:13px;line-height:1.6;margin:0 24px 14px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1);border-radius:6px;overflow-wrap:anywhere}.scc-error{color:var(--dsw-alias-state-error-primary)}
.scc-footer{padding:14px 24px 18px;border-top:1px solid var(--dsw-alias-border-l1);display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap}.scc-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.scc-count{font-size:13px;font-variant-numeric:tabular-nums}.scc-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}.scc-primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary);filter:brightness(.95)}
.scc-pagination{display:flex;justify-content:center;align-items:center;gap:12px;padding:10px 0;font-size:12px;font-variant-numeric:tabular-nums}.scc-empty{padding:28px 0;text-align:center;color:var(--dsw-alias-label-secondary);font-size:14px}.scc-id{font-family:ui-monospace,monospace;font-size:12px;overflow-wrap:anywhere;user-select:all}.scc-dialog ::selection{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent)}
@media(max-width:540px){.scc-dialog{width:calc(100vw - 16px);max-height:calc(100dvh - 20px)}.scc-layout{max-height:calc(100dvh - 22px)}.scc-head{padding:18px 16px 14px}.scc-toolbar{padding:0 16px 12px}.scc-scroll{padding:0 12px}.scc-footer{padding:12px 16px}.scc-note{margin:10px 16px}.scc-status{margin:0 16px 12px}.scc-button{min-height:42px}.scc-footer .scc-primary{flex:1}.scc-search{min-width:100%;box-sizing:border-box}.scc-choice{padding:13px 5px}}
@media(prefers-reduced-motion:no-preference){.scc-button,.scc-choice{transition:background-color 120ms ease}}
`;
    function Icon() {
      return h('svg', { width:16,height:16,viewBox:'0 0 20 20',fill:'none','aria-hidden':true },
        h('path',{d:'M3 4h14M3 16h14M3 10h4m6 0h4m-8-2 2 4m0-4-2 4',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round'}));
    }
    return {
      inject: ['slots', 'locale', 'uiConversation', 'sessions'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }));
        const t = ctx.locale.bind(NS);
        const recoveries=new Map();
        const recoveryKey=id=>'scc2-pending:'+id;
        function readRecovery(id){
          if(recoveries.has(id))return recoveries.get(id);
          try{const value=JSON.parse(sessionStorage.getItem(recoveryKey(id))??'null');
            if(value&&Number.isSafeInteger(value.cursor)&&Array.isArray(value.selection)&&typeof value.operationId==='string')return value;
          }catch{}
          return null;
        }
        function saveRecovery(id,value){
          recoveries.set(id,value);
          try{sessionStorage.setItem(recoveryKey(id),JSON.stringify({cursor:value.cursor,selection:value.selection,operationId:value.operationId}));}catch{}
        }
        function clearRecovery(id){recoveries.delete(id);try{sessionStorage.removeItem(recoveryKey(id));}catch{}}
        // A single exclusive Definition owns only our filtered event objects. Sequence
        // numbers from another Session never match, including in a split-pane layout.
        const filters=new Map();
        let retire=()=>{}, filterQueued=false, filterStopped=false, filterGeneration=0;
        function rebuildFilter() {
          if(filterQueued||filterStopped)return;
          filterQueued=true;
          queueMicrotask(()=>{
            filterQueued=false;
            if(filterStopped)return;
            const objects=[];
            for(const record of filters.values())for(const event of record.selected)objects.push(event);
            retire();retire=()=>{};
            if(!objects.length)return;
            const hidden=new WeakSet(objects);
            let active=true;
            const unregister=ctx.uiConversation.events.register({
              kind:'scc2-hidden:'+ ++filterGeneration,target:'chat',
              match:event=>active&&hidden.has(event)?{id:String(event.seq),role:'start',exclusive:true}:null,
              start:()=>null,update:()=>null,buildViewNode:()=>null,
            });
            retire=()=>{active=false;unregister();};
          });
        }
        function attachFilter(sessionId) {
          const binding=ctx.sessions.binding(sessionId);
          if(!binding)return {update(){},dispose(){}};
          let record=filters.get(sessionId);
          if(record&&record.binding!==binding){record.stop();filters.delete(sessionId);record=null;}
          if(!record){
            record={binding,refs:0,ranges:[],selected:new Set(),stop:()=>{}};
            const refresh=()=>{
              const next=new Set();
              const ranges=record.ranges;
              for(const {event} of binding.eventSource.getSnapshot().entries){
                let lo=0,hi=ranges.length-1,removed=false;
                while(lo<=hi){const mid=(lo+hi)>>1;const [a,b]=ranges[mid];if(event.seq<a)hi=mid-1;else if(event.seq>b)lo=mid+1;else{removed=true;break;}}
                const message=event.type==='user/message'?event.data:event.data?.message;
                if(removed||message?.id?.startsWith('scc2-replay:')||message?.source?.kind==='dsh-session-context-cleaner/v2')next.add(event);
              }
              if(next.size===record.selected.size&&[...next].every(event=>record.selected.has(event)))return;
              record.selected=next;rebuildFilter();
            };
            record.refresh=refresh;
            record.stop=binding.eventSource.subscribe(refresh);
            filters.set(sessionId,record);refresh();
          }
          record.refs++;
          return {
            update(ranges){record.ranges=ranges??[];record.refresh();},
            dispose(){if(--record.refs===0&&filters.get(sessionId)===record){record.stop();filters.delete(sessionId);rebuildFilter();}},
          };
        }
        ctx.effect(()=>()=>{filterStopped=true;for(const record of filters.values())record.stop();filters.clear();retire();},'session-context-cleaner: transcript filters');
        async function call(payload, signal) {
          const url = new URL('api/dsh-session-context-cleaner', document.baseURI);
          const transport = globalThis.__DSH_TRANSPORT__?.fetch;
          let res;
          try {
            res = await (transport ? transport(url.href, { method:'POST', headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal }) : fetch(url,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal}));
            const result = await res.json();
            if (!result.ok) throw Object.assign(new Error(result.error), { code:result.error, sessionId:result.sessionId });
            return result;
          } catch(error) {
            if (error.code) throw error;
            throw Object.assign(new Error('network'), {code: signal?.aborted ? 'cancelled' : 'network'});
          }
        }
        function Cleaner(props) {
          React.useSyncExternalStore(fn=>ctx.locale.subscribe(fn),()=>ctx.locale.getSnapshot());
          const [opened,setOpened] = React.useState(false);
          const [snapshot,setSnapshot] = React.useState(null);
          const [selection,setSelection] = React.useState(()=>new Set());
          const [query,setQuery] = React.useState('');
          const [page,setPage] = React.useState(0);
          const [phase,setPhase] = React.useState('select');
          const [error,setError] = React.useState(null);
          const [loading,setLoading] = React.useState(false);
          const [result,setResult] = React.useState(null);
          const projection=props.useProjection('sessionContextCleaner');
          const filterRef=React.useRef(null);
          React.useEffect(()=>{const filter=attachFilter(props.sessionId);filterRef.current=filter;return ()=>{filter.dispose();filterRef.current=null;};},[props.sessionId]);
          React.useEffect(()=>{filterRef.current?.update(projection?.hiddenRanges??[]);},[props.sessionId,projection]);
          const dialog = React.useRef(null);
          const titleRef = React.useRef(null);
          const entryRef = React.useRef(null);
          const active = React.useRef(null);
          const operation = React.useRef(null);
          const isCreating = React.useRef(false);
          const alive = React.useRef(true);
          const pageSize = 30;
          React.useEffect(()=>{ alive.current=true; return ()=>{ alive.current=false; active.current?.abort(); }; },[]);
          async function load() {
            active.current?.abort();
            const controller = new AbortController(); active.current=controller;
            const recovery=readRecovery(props.sessionId);
            if(recovery){
              operation.current=recovery.operationId;
              setSnapshot(recovery.snapshot??{cursor:recovery.cursor,busy:false,turns:recovery.selection.map((key,i)=>({key,number:i+1,prompt:'',answer:''}))});
              setSelection(new Set(recovery.selection));setPhase('review');setError({code:'network'});setLoading(false);setPage(0);return;
            }
            setLoading(true); setError(null); setSnapshot(null); setSelection(new Set()); setPhase('select'); operation.current=null;
            try {
              const value=await call({action:'preview',sessionId:props.sessionId},controller.signal);
              if (!controller.signal.aborted&&alive.current) { setSnapshot(value); setQuery(''); setPage(0); filterRef.current?.update(value.hiddenRanges); }
            } catch(e) { if (!controller.signal.aborted&&alive.current) setError(e); }
            finally { if (!controller.signal.aborted&&alive.current) setLoading(false); }
          }
          React.useEffect(()=>{
            if (!opened) return;
            const el=dialog.current;
            el.showModal();
            load();
            return ()=>{ active.current?.abort(); if(el.open) el.close(); };
          },[opened,props.sessionId]);
          React.useEffect(()=>{ if(opened) titleRef.current?.focus(); },[opened,phase]);
          function close() { if(!isCreating.current) { setOpened(false); entryRef.current?.focus(); } }
          const all = snapshot?.turns??[];
          const matched=React.useMemo(()=>{
            const q=query.trim().toLocaleLowerCase();
            return all.filter(item=>phase==='review'?selection.has(item.key):(!q||`${item.number} ${item.prompt} ${item.answer}`.toLocaleLowerCase().includes(q)));
          },[all,query,phase,selection]);
          const pages=Math.max(1,Math.ceil(matched.length/pageSize));
          const safePage=Math.min(page,pages-1);
          const visible=matched.slice(safePage*pageSize,(safePage+1)*pageSize);
          function toggle(key) { operation.current=null; setError(null); setSelection(before=>{ const next=new Set(before); if(next.has(key))next.delete(key);else next.add(key);return next; }); }
          async function clean() {
            if(isCreating.current)return;
            isCreating.current=true; setPhase('cleaning'); setError(null);
            operation.current??=crypto.randomUUID();
            const controller = new AbortController(); active.current=controller;
            try {
              const input={action:'clean',sessionId:props.sessionId,cursor:snapshot.cursor,selection:[...selection].sort((a,b)=>a-b),operationId:operation.current};
              saveRecovery(props.sessionId,{...input,snapshot});
              const value=await call(input,controller.signal);
              clearRecovery(props.sessionId);
              if(!alive.current)return;
              filterRef.current?.update(value.hiddenRanges);
              setResult(value); setPhase('done');
              // Remain on this Session. The native event/projection feed updates the view.
              void ctx.sessions.refreshProjections(props.sessionId).catch(e=>console.warn('context-cleaner: projection refresh failed',e));
            } catch(e) {
              if(['stale','invalid','unsupported','notFound','accessDenied','tooLarge'].includes(e.code))clearRecovery(props.sessionId);
              if(alive.current){ setError(e); setPhase('review'); }
            }
            finally { isCreating.current=false; }
          }
          const failure = error ? (zh[error.code] ? t(error.code) : t('hostFailed')) : null;
          const canReview=selection.size>0&&!snapshot?.busy&&!loading;
          const button=(label,onClick,extra={})=>h('button',{type:'button',className:'scc-button',onClick,...extra},label);
          function row(item,readonly=false) {
            return h('li',{key:item.key,className:'scc-row'},h('label',{className:'scc-choice','data-selected':selection.has(item.key)},
              readonly?null:h('input',{type:'checkbox',checked:selection.has(item.key),onChange:()=>toggle(item.key),'aria-label':t('number',{n:item.number})}),
              h('div',{className:'scc-exchange'},
                h('div',{className:'scc-meta'},h('span',null,t('number',{n:item.number})),item.attachments?h('span',null,t('attachment',{n:item.attachments})):null),
                h('div',{className:'scc-prompt'},item.prompt||t('noPrompt')),
                h('p',{className:'scc-answer'},item.answer||t('noAnswer')))));
          }
          return h(React.Fragment,null,
            h('style',null,css),
            h('button',{ref:entryRef,type:'button',className:'scc-entry',onClick:()=>{setOpened(true);setResult(null);setPhase('select');},title:t('entry')},h(Icon),t('entry')),
            opened?h('dialog',{ref:dialog,className:'scc-dialog','aria-labelledby':'scc-title-'+props.sessionId,onCancel:e=>{e.preventDefault();e.stopPropagation();close();},onKeyDown:e=>{e.stopPropagation();if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault();},onKeyUp:e=>e.stopPropagation(),onSubmit:e=>{e.preventDefault();e.stopPropagation();},onClose:()=>{if(!isCreating.current)setOpened(false);}},
              h('div',{className:'scc-layout','aria-busy':loading||phase==='cleaning'},
                h('header',{className:'scc-head'},h('h2',{ref:titleRef,tabIndex:-1,id:'scc-title-'+props.sessionId},t(phase==='done'?'saved':phase==='review'||phase==='cleaning'?'confirmTitle':'title')),h('p',null,t(phase==='review'||phase==='cleaning'?'confirm':'intro'))),
                phase==='select'?h('div',{className:'scc-toolbar'},
                  h('input',{className:'scc-search',type:'search',value:query,'aria-label':t('search'),placeholder:t('search'),disabled:loading,onChange:e=>{setQuery(e.target.value);setPage(0);}}),
                  button(t('refresh'),load,{disabled:loading}),
                  button(t('selectPage'),()=>{operation.current=null;setSelection(before=>new Set([...before,...visible.map(item=>item.key)]));},{disabled:!visible.length||loading}),
                  button(t('clear'),()=>{operation.current=null;setSelection(new Set());},{disabled:!selection.size||loading})):null,
                loading?h('p',{className:'scc-status',role:'status'},t('loading')):null,
                snapshot?.busy&&phase==='select'?h('p',{className:'scc-status',role:'status'},t('sourceBusy')):null,
                failure?h('div',{className:'scc-status scc-error',role:'alert'},failure,error.sessionId?h('p',{className:'scc-id'},error.sessionId):null):null,
                phase==='cleaning'?h('p',{className:'scc-status',role:'status'},t('cleaning')):null,
                phase==='done'&&result?h('div',{className:'scc-scroll'},h('p',{role:'status'},t('cleaned',result))):null,
                phase==='select'||phase==='review'?h('div',{className:'scc-scroll'},
                  !loading&&!visible.length?h('p',{className:'scc-empty'},t(all.length?'none':'empty')):null,
                  h('ul',{className:'scc-list','aria-label':t(phase==='review'?'reviewList':'history')},...visible.map(item=>row(item,phase==='review'))),
                  matched.length>pageSize?h('nav',{className:'scc-pagination','aria-label':t('history')},button(t('prev'),()=>setPage(safePage-1),{disabled:safePage===0}),h('span',null,t('page',{n:safePage+1,total:pages})),button(t('next'),()=>setPage(safePage+1),{disabled:safePage===pages-1})):null):null,
                h('p',{className:'scc-note'},selection.size===all.length&&all.length?t('allSelected'):t('source')),
                h('footer',{className:'scc-footer'},
                  h('span',{className:'scc-count','aria-live':'polite'},snapshot?`${t('selected',{n:selection.size})} · ${t('keep',{n:all.length-selection.size})}`:''),
                  h('div',{className:'scc-actions'},
                    button(t(phase==='done'?'close':phase==='review'&&!readRecovery(props.sessionId)?'back':'cancel'),phase==='review'&&!readRecovery(props.sessionId)?()=>{setPhase('select');setPage(0);}:close,{disabled:phase==='cleaning'}),
                    phase==='select'?button(t('review'),()=>{setPhase('review');setPage(0);},{className:'scc-button scc-primary',disabled:!canReview}):null,
                    phase==='review'?button(t('clean'),clean,{className:'scc-button scc-primary',disabled:error?.code==='stale'}):null,
                    phase==='done'?button(t('continue'),close,{className:'scc-button scc-primary'}):null)))):null);
        }
        ctx.slots.inject('conversation.input.left',()=>ctx.slots.register({name:'conversation.input.left',id:'session-context-cleaner',order:45,label:()=>t('entry')},Cleaner));
      },
    };
  },
});
