// Version 1 remains immutable once used for an assessment.
export const rubricVersion=1 as const;
export const rubric=[
 {key:'technical',label:'Technical knowledge',max:30},
 {key:'coding',label:'Coding / debugging',max:30},
 {key:'problemSolving',label:'Problem solving',max:15},
 {key:'communication',label:'Communication clarity',max:10},
 {key:'english',label:'English proficiency',max:10},
 {key:'explanation',label:'Code explanation',max:5},
] as const;
export const rankingPolicy={enabled:false,reason:'Trusted execution, difficulty calibration and verified conversation evidence are not yet available together.',award:'First qualifying completion per user and topic',tieBreak:'Total points descending, reachedAt ascending, user ID ascending',theory:'Theory ranking rubric pending'} as const;
