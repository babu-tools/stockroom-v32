import {useEffect,useMemo,useState} from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import { Boxes, CircleHelp, ClipboardList, DatabaseBackup, HardDrive, LayoutGrid, Settings2, Truck, Warehouse } from "lucide-react";
import {toast,Toaster} from "sonner";
import {type Page, type Props, Modal} from "./ui";
import {Products, Suppliers} from "./products";
import {Orders} from "./orders";
import {Deliveries} from "./deliveries";
import {Home} from "./home";
import {PrintReport,ShoppingReport} from "./print-report";
import {shoppingList} from "../lib/orders.ts";
import {DataTools} from "./data";
import {backupDue} from "../lib/backup.ts";
import {storageKey} from "../lib/namespace.ts";
import {useDevice,useOffline} from "./device";
import "./styles.css";
import {CoverCorner,Entrance} from "./entrance";

const pages=[
  {name:"ホーム",icon:LayoutGrid,kicker:"OVERVIEW",heading:"今日の在庫と発注"},
  {name:"発注リスト",icon:ClipboardList,kicker:"ORDERS",heading:"発注リスト"},
  {name:"到着待ち",icon:Truck,kicker:"DELIVERIES",heading:"到着待ち"},
  {name:"倉庫在庫",icon:Warehouse,kicker:"WAREHOUSE",heading:"倉庫在庫"},
  {name:"品目設定",icon:Settings2,kicker:"PRODUCTS",heading:"品目設定"},
] as const;
const pageKey=storageKey("stockroom-page"), supplierKey=storageKey("stockroom-supplier");
function startPage():Page {
  try{return pages.find(p=>p.name===sessionStorage.getItem(pageKey))?.name??"ホーム"}catch{return "ホーム"}
}
function startFilter(){
  try{return sessionStorage.getItem(supplierKey)||"all"}catch{return "all"}
}

function Inventory({ready}:{ready:boolean}){
  const {snapshot,busy,save,restore,refresh,error,day,protection,protectionState}=useDevice();
  const [page,setPage]=useState<Page>(startPage);
  const [scope,setScope]=useState(startFilter);
  const onFilter=(id:string)=>{
    setScope(id);
    try{sessionStorage.setItem(supplierKey,id)}catch{/* The in-memory filter still applies. */}
  };
  const [target,setTarget]=useState<string>();
  const [manage,setManage]=useState(false);
  const [create,setCreate]=useState(false);
  const [help,setHelp]=useState(false);
  const [printedAt,updatePrint]=useState<string|null>(null);
  useEffect(()=>{
    const prepare=()=>flushSync(()=>updatePrint(at=>at??new Date().toISOString()));
    const finish=()=>updatePrint(null);
    window.addEventListener("beforeprint",prepare);
    window.addEventListener("afterprint",finish);
    return ()=>{
      window.removeEventListener("beforeprint",prepare);
      window.removeEventListener("afterprint",finish);
    };
  },[]);
  const date=new Date(day).toLocaleDateString("ja-JP",{timeZone:"Asia/Tokyo",month:"long",day:"numeric",weekday:"long"});
  const active=pages.find(p=>p.name===page)!;
  const go:Props["go"]=(name,scope="all")=>{
    setPage(name);setCreate(false);setTarget(undefined);onFilter(scope);
    try{sessionStorage.setItem(pageKey,name)}catch{/* Navigation still works without session storage. */}
    window.scrollTo({top:0,behavior:"instant"});
  };
  const openData=()=>{void protection.check();setManage(true)};
  const print=()=>{
    flushSync(()=>updatePrint(new Date().toISOString()));
    try{window.print()}catch{updatePrint(null);toast.error("印刷画面を開けませんでした。端末の印刷設定をご確認ください。")}
  };
  const data=snapshot?.data;
  const filter=scope==="none"||data?.suppliers.some(v=>String(v.id)===scope)?scope:"all";
  const shopping=useMemo(()=>data&&page==="発注リスト"?shoppingList(data,filter):null,[data,page,filter]);
  const nav=pages.map(p=><button key={p.name} aria-label={p.name} aria-current={p.name===page?"page":undefined}
    className={"nav-item"+(p.name===page?" active":"")} onClick={()=>go(p.name)}>
    <p.icon size={20}/><span>{p.name}</span></button>);
  const props=data?{data,save,busy,filter,go}:null;
  return <>
    <div className="app-shell" data-page={page}>
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Boxes size={23}/></div><div><strong>STOCKROOM</strong><small>店舗在庫・発注管理</small></div></div>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="メインメニュー">{nav}</nav>
        <div className="sidebar-bottom"><HardDrive size={20}/><div><strong>この端末に保存</strong><small>STOCKROOM　v32</small></div></div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <div className="mobile-brand"><Boxes size={20}/>STOCKROOM</div>
          <span className="today">{date}</span>
          <div className="inline">
            <button className={"top-link"+(data&&backupDue(data)?" remind":"")} onClick={openData} disabled={!data||!!error} aria-label="データ管理"><DatabaseBackup size={17}/>データ管理</button>
            <button className="top-link" aria-label="使い方" onClick={()=>setHelp(true)}><CircleHelp size={17}/><span>使い方</span></button>
          </div>
          <CoverCorner/>
        </header>
        <div className="content">
          <div className="page-heading"><div><div className="section-kicker">{active.kicker}</div><h1>{active.heading}</h1></div><span className="mobile-date">{date}</span></div>
          {error?<section className="panel padded" role="alert"><h2>データを読み込めませんでした</h2><p>{error}</p>
            <p>元のデータは上書きしていません。サイトデータを消さずに、もう一度お試しください。</p>
            <button className="secondary" onClick={()=>void refresh()}>再読み込み</button></section>:
          !snapshot||!data||!props?<p role="status">この端末の在庫を読み込んでいます…</p>:<>
            {page!=="ホーム"&&<Suppliers {...props} setup={page==="品目設定"} onFilter={onFilter}/>}
            {page==="ホーム"&&<Home {...props} create={()=>{go("品目設定");setCreate(true)}} manage={openData} openDelivery={key=>{go("到着待ち");setTarget(key)}}/>}
            {shopping&&<Orders {...props} list={shopping} print={print}/>}
            {page==="到着待ち"&&<Deliveries {...props} target={target}/>}
            {(page==="倉庫在庫"||page==="品目設定")&&<Products key={page} {...props} setup={page==="品目設定"} openNew={create} onDismiss={()=>setCreate(false)} onFilter={onFilter} print={print} manage={openData}/>}
            {manage&&<DataTools {...props} ready={ready} until={snapshot.undoUntil} close={()=>setManage(false)}
              protectionState={protectionState} requestProtection={protection.request}
              restore={async(s,rev)=>{const ok=await restore(s,rev);if(ok)go("ホーム");return ok}}/>}
          </>}
        </div>
      </main>
      <nav className="mobile-nav" aria-label="モバイルメニュー">{nav}</nav>
    </div>
    {help&&<Modal title="STOCKROOMの使い方" onClose={()=>setHelp(false)} wide>
      <div className="help">
        <h3>じゃんけんと白い画面</h3><p>グー、グー、パーの順に押すと白い画面になります。右上の隅で在庫管理を開き、もう一度右上を押すと白い画面に戻ります。白い画面のほかの場所を押すとじゃんけんに戻ります。この操作にパスワード保護の機能はありません。</p>
        <h3>初めにホーム画面に追加</h3><p>iPhoneはSafariの共有メニュー、AndroidはChromeのメニューからホーム画面に追加します。追加したアイコンを開き、そちらで入力や移行をしてください。通常のブラウザと別々に保存される場合があります。</p>
        <h3>1　品目設定</h3><p>倉庫管理品は、在庫が「発注基準」を下回ると候補に出ます。「目標在庫数」は補充したい数です。基準3本、目標10本、在庫2本なら不足は8本。3本入りなら3ケースを提案し、入荷後は11本です。箱を使わない品目は入数を1にします。</p>
        <p>更新前の倉庫品は発注基準が目標の初期値です。「品目設定」で目標を変えられます。「実数変更」で現在庫を直せます。「店舗のみ」は毎回の発注ケース数を使います。</p>
        <p>「品目設定」で全品目の共通税率を変更できます。各品目にケース単価かバラ単価を円で入力し、税込・税抜を選びます。単価は空欄のままでも発注できます。</p>
        <h3>2　倉庫から持ち出す</h3><p>「倉庫在庫」から数量を入力します。複数なら「まとめて持ち出す」で一覧を作り、確認して確定します。実際の数と違うときは「実数を修正」を使います。</p>
        <h3>3　自分で注文・メール依頼</h3><p>「発注リスト」の「手動で品目を追加」で、品目名の一部や発注元を検索できます。「らっぷ 30」のようにスペースで区切ると、両方を含む品目に絞れます。該当する品目の「追加」を押してください。</p>
        <p>「自動」の下書きは在庫や目標、入数に合わせて数量が変わり、目標に達するとリストから外れます。数量を変えると「手動」に切り替わります。更新前の下書きも「手動」で数量を維持します。再計算するときは「自動」を押します。アプリが勝手に注文することはありません。</p>
        <p>金額はチェックした品目の税込目安です。ケース単価のバラ分は入数で割り、税抜分にだけ税を加えます。発注元ごとに1円未満を四捨五入し、合算します。単価未設定の品目は金額に含めません。</p>
        <p>「今回の買い物」の「○品目を印刷」で、チェックを入れた品目を発注元別にA4で印刷できます。発注元の絞り込みは反映されます。文字検索で隠れたチェック済みの品目も印刷します。</p>
        <p>「倉庫在庫」のプリンターボタンで、全品目の在庫表を発注元ごとに別の用紙に印刷できます。1枚に収まらないときは、続きのページにも発注元名と見出しが付きます。</p>
        <p>イオンなどで買った品目にチェックを入れ、数量を確認して注文済みにします。「品目設定」の「到着までの日数」から到着目安を自動計算します。配達日が決まっていれば「日時を指定」で選択した全品目に同じ日を設定できます。担当者へ頼むときはメール送信後に送信済みにします。</p>
        <h3>4　到着待ち</h3><p>目安の日を過ぎた未着の注文は赤く表示します。予定が決まったら「日時変更」で修正できます。届いた商品を確認して受け取ります。分納と欠品は「欠品・数量変更」で指定します。間違えたら「履歴・修正」から戻せます。受取後に在庫を動かしている場合は実数を確認してください。</p>
        <h3>5　バックアップ</h3><p>ほかの端末や旧版との自動同期はありません。端末の故障やサイトデータ削除に備え「データ管理」からファイルを保存します。</p>
        <h3>6　自動削除対策</h3><p>在庫などを保存するときに、空き容量不足による自動削除から守るようブラウザに申請します。「データ管理」で保護の状態を確認し、必要に応じて再申請できます。サイトデータを手動で削除すると、保護済みでも在庫が消えます。</p>
        <p className="note">v32　{ready?"オフライン利用可能":"オフラインの準備が完了していません。接続した状態で再度お試しください。"}</p>
      </div>
    </Modal>}
    {data&&!error&&(shopping?<ShoppingReport data={data} list={shopping} printedAt={printedAt}/>:
      <PrintReport items={data.items} lines={data.lines} suppliers={data.suppliers} printedAt={printedAt}/>)}
  </>
}

function App(){
  const ready=useOffline();
  return <>
    <Entrance><Inventory ready={ready}/></Entrance>
    <Toaster position="top-center" richColors duration={2200} visibleToasts={2}
      offset={{top:80}} mobileOffset={{top:"calc(70px + env(safe-area-inset-top))"}}
      containerAriaLabel="通知" toastOptions={{closeButtonAriaLabel:"通知を閉じる"}}/>
  </>
}
const root=createRoot(document.getElementById("root")!);
// Do not load or display the inventory in an embedded page.
root.render(window.self===window.top ? <App/> :
  <p><a href="./" target="_blank" rel="noopener noreferrer">じゃんけんを開く</a></p>);
