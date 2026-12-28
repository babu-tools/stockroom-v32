import type {Hand,Result} from "../lib/janken.ts";

const ink="#162f50", white="#fffef8", shade="#c6def2";

function Fist(){
  return <>
    <path fill={white} d="M54 178c-22-10-32-32-32-57V99q0-12 12-19V64c0-22 25-27 36-13C77 28 103 28 111 47c13-15 36-8 37 12 14-6 30 3 30 19v39q0 42-32 61z"/>
    <path stroke="none" fill={shade} d="M27 119q7 12 20 14 7 26 43 31h22q49-6 53-53V72l9 5v40q0 41-29 59H55q-28-16-28-57"/>
    <path fill="none" d="M70 51v28m41-32v36c0 23 37 24 37 0V59m0 23c0 22 30 22 30-2M96 105q-6 4-16 4"/>
    <path fill={shade} stroke="none" d="M73 79h18q21 2 14 23-6 14-37 13l-10-9z"/>
    <path fill={white} d="M34 80c8-5 42-9 55-6 24 5 17 31-6 35l-18 2c-7 12-14 16-22 16"/>
    <path fill="none" stroke={ink} strokeWidth="4" d="M65 111q9 0 13 8"/>
  </>;
}

function Scissors(){
  return <>
    <path fill={white} d="M55 178q-30-14-30-51v-21c0-12 6-20 19-24L27 37C15 9 48-1 59 24l31 55 22-59c10-24 44-14 35 13l-15 49c14-9 29 0 30 12 12 0 20 9 20 21v11q0 36-36 52z"/>
    <path fill={shade} stroke="none" d="M33 126q11 10 20 10 11 29 52 27 44-2 56-35l16-17v16q-1 33-32 49H57q-21-11-24-50M94 87l34-64q7-12 15-2l-17 62-15 15z"/>
    <path fill={white} d="M132 82c-23 18-8 43 12 35 15-6 20-17 18-23m-16 24q3 13 16 11 14-3 20-12"/>
    <path fill={shade} stroke="none" d="M53 90h55l-6 24-24 10-20-10z"/>
    <path fill={white} d="M44 82q21-5 50 1c26 5 17 32-6 34l-17 1c-5 8-13 13-21 13"/>
    <path d="M72 118q6 0 9 7" fill="none" strokeWidth="4"/>
  </>;
}

function Palm(){
  return <>
    <path fill={white} d="M56 178Q36 162 26 142L8 109c-10-21 12-35 26-20l13 16-9-60c-5-26 24-32 29-8l10 43-1-58c-1-24 30-25 31 0l2 54 10-47c5-24 35-20 31 6l-7 52 13-26c10-21 37-10 29 12l-15 51q-5 36-24 54z"/>
    <path fill={shade} stroke="none" d="M28 138q35 28 79 25 38-1 50-36l22-64q6 4 1 15l-13 47q-6 35-23 51H57q-18-13-29-38m21-36 5-4 10-6 6-6-15-39z"/>
    <path fill="none" strokeWidth="4.5" d="M47 105q15 1 22 18m9-36q29-11 53 1"/>
  </>;
}

// The launcher, the opponent and the three keys share these original drawings.
export function Glove({hand,face=false,expression}:{hand:Hand;face?:boolean;expression?:Result}){
  return <g stroke={ink} strokeWidth={face?6.3:8.2} strokeLinecap="round" strokeLinejoin="round">
    {hand==="グー"?<Fist/>:hand==="チョキ"?<Scissors/>:<Palm/>}
    {face&&<g transform={hand==="パー"?"translate(4 -8)":"translate(0 0)"}>
      <g stroke="none" fill="#ff9793"><ellipse cx="62" cy="148" rx="10" ry="5"/><ellipse cx="139" cy="148" rx="10" ry="5"/></g>
      {expression==="win"?<path d="m73 132 9 7-9 6m55-13-9 7 9 6m-36 7q8-8 16 0" fill="none" strokeWidth="5"/>:
      <>
        {expression==="loss"?<path d="M70 140q6-12 13 0m34 0q6-12 13 0" fill="none" strokeWidth="5"/>:
        <g className="jk-eyes" fill={ink} stroke="none"><rect x="72" y="129" width="10" height="16" rx="5"/><rect x="118" y="129" width="10" height="16" rx="5"/></g>}
        {expression==="draw"?<circle cx="100" cy="148" r="5" stroke="none" fill={ink}/>:
        <path d="M91 144q9 13 18 0" strokeWidth="5" fill="none"/>}
      </>}
    </g>}
    <rect x="50" y="173" width="101" height="31" rx="12" fill="#ffb423"/>
    <path d="M56 189q-1-11 9-11h72q9 0 9 7l-10 4z" fill="#ffe064" stroke="none"/>
    <path d="M67 182h17" stroke="#fff2ac" strokeWidth="5"/>
  </g>;
}

export function HandArt(props:Parameters<typeof Glove>[0]){
  return <svg viewBox="0 0 200 212" aria-hidden="true"><Glove {...props}/></svg>;
}

export function Parcel(){
  return <svg viewBox="0 0 280 260" aria-hidden="true">
    <g className="jk-lift"><g transform="translate(84 14) scale(.52)"><Glove hand="パー" face/></g></g>
    <g stroke={ink} strokeWidth="6" strokeLinejoin="round">
      <path fill="#a95c35" d="M46 125 140 96l94 29-94 28z"/>
      <path fill="#ffcd69" d="m46 125 94 28 94-28v88l-94 30-94-30z"/>
      <path fill="#efa54c" d="m140 153 94-28v88l-94 30z"/>
      <path fill="#fff1b5" d="m77 135 31 9v30l-16-10-15 1z"/>
      <path className="jk-flap jk-flap-l" fill="#fca84b" d="m46 125 94 28 19-38-94-29z"/>
      <path className="jk-flap jk-flap-r" fill="#ffe198" d="m234 125-94 28-19-38 94-29z"/>
    </g>
  </svg>;
}
