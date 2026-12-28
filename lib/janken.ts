export const hands=["グー","チョキ","パー"] as const;
export type Hand=typeof hands[number];
export type Result="win"|"loss"|"draw";
export type Score={win:number;loss:number;draw:number;streak:number;best:number};

export function zeroScore():Score {
  return {win:0,loss:0,draw:0,streak:0,best:0};
}

export function judge(player:Hand,opponent:Hand):Result {
  if(player===opponent)return "draw";
  return hands[(hands.indexOf(player)+1)%3]===opponent?"win":"loss";
}

export function record(score:Score,result:Result):Score {
  const streak=result==="win"?score.streak+1:result==="loss"?0:score.streak;
  return {...score,[result]:score[result]+1,streak,best:Math.max(streak,score.best)};
}

// Read taps before the animation starts. The last two rocks also count after
// a longer sequence, with no dependency on the opponent's move or the clock.
export function nextGesture(rocks:number,hand:Hand) {
  return {rocks:hand==="グー"?Math.min(rocks+1,2):0,white:rocks===2&&hand==="パー"};
}
