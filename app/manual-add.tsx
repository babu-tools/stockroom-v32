import {useLayoutEffect,useRef,useState} from "react";
import {ChevronDown, Plus, Search, X} from "lucide-react";
import {manualResults} from "../lib/item-search.ts";
import {stockPlan} from "../lib/domain.ts";
import {amount,Empty,type Props} from "./ui";

const pageSize=8;

export function ManualAdd({data,filter,busy,go,add}:Pick<Props,"data"|"filter"|"busy"|"go">&{add:(id:number)=>void}) {
  const [query,setQuery]=useState("");
  const [browse,setBrowse]=useState(false);
  const [limit,setLimit]=useState(pageSize);
  const input=useRef<HTMLInputElement>(null);
  const panel=useRef<HTMLElement>(null);
  const open=browse||!!query.trim();
  const results=open?manualResults(data,filter,query):[];
  const more=Math.min(pageSize,results.length-limit);
  // Give the first match room above the phone keyboard, without scrolling on each keystroke.
  useLayoutEffect(()=>{
    if(open&&window.matchMedia("(max-width:700px), (pointer:coarse)").matches)
      panel.current?.scrollIntoView({block:"start"});
  },[open]);
  function search(text:string){
    setQuery(text);
    setBrowse(false);
    setLimit(pageSize);
  }
  function close(){
    search("");
    if(panel.current && panel.current.getBoundingClientRect().top<0)
      panel.current.scrollIntoView({block:"start"});
  }
  return <section ref={panel} className="panel manual-add" aria-label="手動で品目を追加">
    <div className="panel-heading">
      <h2>手動で品目を追加</h2>
      <button type="button" className="link" aria-expanded={open} aria-controls="manual-results"
        onClick={()=>open?close():setBrowse(true)}>{open?"閉じる":"一覧を見る"}</button>
    </div>
    <div className="panel-search">
      <div className="manual-search">
        <Search size={18} aria-hidden="true"/>
        <input type="search" ref={input} value={query} placeholder="品目名の一部や発注元" aria-label="追加する品目を検索"
          autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" aria-controls="manual-results"
          onChange={e=>search(e.target.value)} onKeyDown={e=>{
            if(e.nativeEvent.isComposing||e.keyCode===229)return;
            if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur()}
            if(e.key==="Escape"){e.preventDefault();close()}
          }}/>
        {query&&<button type="button" className="icon" aria-label="品目の検索をクリア" onClick={()=>{search("");input.current?.focus()}}><X/></button>}
      </div>
    </div>
    <div id="manual-results" hidden={!open}>
      {open&&<>
        <div className="group-title">
          <span role="status">{results.length}品目</span>
          {filter!=="all"?<button type="button" className="link" onClick={()=>go("発注リスト","all")}>すべての発注元で探す</button>:
            <small>スペースで絞り込み</small>}
        </div>
        {!results.length&&<Empty>{query.trim()?"該当する品目がありません。短い言葉でもう一度探してください。":"表示できる品目がありません。"}</Empty>}
        {results.slice(0,limit).map(({item:i,supplier,inDraft,pending,canAdd})=>{
          const kind=i.kind==="store"?"店舗のみ":"倉庫管理";
          const plan=i.kind==="warehouse"&&canAdd?stockPlan(i):null;
          return <div key={i.id} className="row manual-row">
            <div className="grow">
              <strong>{i.name}</strong>
              <div className="sub">{supplier} ・ {kind}{i.kind==="store"&&pending&&"（到着待ちあり）"}</div>
              <div className="sub">1ケース {i.units_per_case}{i.unit_name}{i.kind==="warehouse"&&" ・ 在庫 "+amount(i)}</div>
              {plan&&<div className="sub stock-goal">目標 {plan.target}{i.unit_name} · {plan.cases?"自動で "+amount(i,plan.suggested):"手動で "+amount(i,i.units_per_case)}</div>}
            </div>
            <div aria-live="polite">
              {canAdd?<button type="button" className="secondary" disabled={busy}
                aria-label={i.name+"（"+supplier+"・"+kind+"）を追加"} onClick={()=>add(i.id)}><Plus size={16}/>追加</button>:
                <span className="tag">{inDraft?"追加済み":"到着待ち"}</span>}
            </div>
          </div>;
        })}
        {results.length>pageSize&&<div className="pair panel-foot">
          {more>0&&<button type="button" className="link" onClick={()=>setLimit(n=>n+pageSize)}><ChevronDown size={16}/>さらに{more}品目を表示</button>}
          <button type="button" className="link" onClick={close}>一覧を閉じる</button>
        </div>}
      </>}
    </div>
  </section>
}
