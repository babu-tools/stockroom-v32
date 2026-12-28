import {useEffect,useRef,useState,type Dispatch,type SetStateAction} from "react";
import {RotateCcw,Trophy} from "lucide-react";
import {hands,judge,nextGesture,record,zeroScore,type Hand,type Result,type Score} from "../lib/janken.ts";
import {HandArt} from "./hands";

const results={win:"あなたの勝ち！",loss:"あなたの負け",draw:"あいこ！"};
const names={win:"勝ち",loss:"負け",draw:"あいこ"};
const colors=["#ff5d67","#ffcc32","#176af2","#17bb81","#ffffff"];
type Round={player:Hand;opponent:Hand;result:Result;id:number};

function Sky(){
  return <div className="jk-sky" aria-hidden="true">
    <div className="jk-rays"/>
    <div className="jk-clouds"><i/><i/><i/><i/></div>
    <svg className="jk-fields" viewBox="0 0 900 260" preserveAspectRatio="none">
      <path fill="#a4e77e" d="M0 48Q94-5 211 68T409 94Q582 152 701 67Q817-4 900 41V260H0Z"/>
      <path fill="#7ad78a" d="M0 55Q112 92 157 101Q290 132 462 110T706 121T900 60V260H0Z"/>
      <path fill="#d9ed64" d="M0 90Q103 62 211 127T461 156Q636 84 760 132Q853 164 900 143V260H0Z"/>
      <path fill="#b1e555" d="M0 110Q89 171 249 157T503 164Q717 209 900 97V260H0Z"/>
      <path fill="#8bda64" d="M0 203Q70 138 198 190T435 190Q601 136 684 180Q815 245 900 161V260H0Z"/>
    </svg>
    <div className="jk-flowers"><i/><i/><i/><i/></div>
  </div>;
}

function Splash(){
  return <div className="jk-splash" aria-hidden="true">
    {Array.from({length:32},(_,i)=><i key={i} style={{
      backgroundColor:colors[i%colors.length],
      left:(i*37%100)+"%",animationDelay:((i*19)%23)/100+"s",
      animationDuration:(.95+(i%7)*.11)+"s"
    }}/>)}
  </div>;
}

function Wordmark(){
  return <h1 className="jk-title" aria-label="じゃんけん">
    <svg viewBox="0 0 370 98" aria-hidden="true">
      <g stroke="#172f51" strokeWidth="4" strokeLinejoin="round" fill="#ffdd42">
        <path d="m10 34 7-7 12 18zm-7 18 4-6 16 8zM360 34l-7-7-12 18zm7 18-4-6-16 8z"/>
      </g>
      {["#142e51","#142e51","#fffdf4"].map((s,n)=>
        <g key={n} fill={s} stroke={s} strokeWidth={[13,11,2.3][n]} strokeLinejoin="round" transform={n===0?"translate(0,5)":undefined}>
          {Array.from("じゃんけん！").map((c,i)=><text key={i} x="0" y="0" textAnchor="middle"
            transform={"translate("+[62,111,165,226,286,330][i]+" "+[76,76,67,68,73,80][i]+") rotate("+[-11,-4,-4,5,9,14][i]+")"}
            fontSize={i===1?50:61} fill={i===5&&n===2?"#ffde39":undefined} stroke={i===5&&n===2?"#ffde39":undefined}>{c}</text>)}
        </g>)}
    </svg>
  </h1>;
}

export function Janken({score,setScore,onWhite}:{score:Score;setScore:Dispatch<SetStateAction<Score>>;onWhite:()=>void}){
  const [round,setRound]=useState<Round>();
  const [step,chant]=useState(0);
  const rocks=useRef(0);
  const turn=useRef(0);
  const timers=useRef<number[]>([]);
  function stop(){
    for(const t of timers.current)window.clearTimeout(t);
    timers.current=[];
  }
  useEffect(()=>stop,[]);

  function play(player:Hand){
    stop();
    const gesture=nextGesture(rocks.current,player);
    rocks.current=gesture.rocks;
    if(gesture.white){onWhite();return}
    const opponent=hands[Math.floor(Math.random()*hands.length)];
    const result=judge(player,opponent);
    setRound({player,opponent,result,id:++turn.current});
    const instant=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finish=()=>{
      chant(instant?4:3);
      setScore(s=>record(s,result));
    };
    if(instant){finish();return}
    chant(1);
    timers.current=[window.setTimeout(()=>chant(2),240),window.setTimeout(finish,495),window.setTimeout(()=>chant(4),810)];
  }
  function reset(){
    stop();rocks.current=0;
    setRound(undefined);chant(0);setScore(zeroScore());
  }
  const revealed=round&&step>=3?round:undefined;
  const label=step===1?"じゃん…":step===2?"けん…":step===3?"ぽん！":revealed?results[revealed.result]:"どの手でいく？";
  return <main className="jk-game">
    <Sky/>
    <div className="jk-board">
      <div className="jk-top">
        <div className="jk-best"><Trophy size={19} fill="#ffcc39" strokeWidth={2.3}/>最高 <b>{score.best}</b> 連勝</div>
        <button type="button" aria-label="戦績をリセット" title="戦績をリセット" onClick={reset}><RotateCcw size={20} strokeWidth={2.6}/></button>
      </div>
      <Wordmark/>
      <div className="jk-stage" aria-hidden="true">
        <div className="jk-sparkles"><i/><i/><i/><i/></div>
        <div className="jk-shadow"/>
        <div key={round?.id??0} className={"jk-hand "+(revealed?"jk-reveal":round?"jk-count":"jk-idle")}>
          <HandArt hand={revealed?.opponent??"グー"} face expression={revealed?.result}/>
        </div>
      </div>
      <div className="jk-comment" data-outcome={revealed?.result}>
        <div>{label}</div>
        <span aria-live="polite" aria-atomic="true">
          {revealed?<><b className="jk-sr">{results[revealed.result]}</b>あなたは{revealed.player}　相手は{revealed.opponent}</>:"好きな手をタップ！"}
        </span>
      </div>
      <div className="jk-keys" role="group" aria-label="出す手を選ぶ">
        {hands.map(hand=><button key={hand} type="button" aria-label={hand} onClick={()=>play(hand)} data-picked={round?.player===hand}>
          <HandArt hand={hand}/><span>{hand}</span>
        </button>)}
      </div>
      <div className="jk-score" role="group" aria-label="今回の戦績">
        {(["win","loss","draw"] as const).map(r=>
          <div key={r} data-result={r}><span>{names[r]}</span><b>{score[r]}</b></div>)}
      </div>
      <p className="jk-streak">ただいま <b>{score.streak}</b> 連勝</p>
    </div>
    {revealed?.result==="win"&&<Splash key={revealed.id}/>}
  </main>;
}
