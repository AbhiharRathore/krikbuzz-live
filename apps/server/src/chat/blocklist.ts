// Words and phrases that never appear in the chat, in English, Hinglish and Hindi. Each one counts
// only as whole words, so other forms of a word have entries of their own. moderation.ts finds
// them also when they are written as "fuuuck", "sh1t", "f**k" or "f u c k".
//
// Left out on purpose, because in this chat they are mostly innocent: "chakka" (a six), "choot",
// "chut" and "chod" (a dropped catch), "kutti" (small, or a name), "bc" (because), "cum" (as in
// "bowler cum batter"), "fag" (as in "the fag end of the innings"), "duck", "niggle", "chink" and
// "sale".

const ENGLISH = `
  fuck, fucks, fucked, fucker, fuckers, fucking, fuckin, fuckoff, fuk, fck, fcking, stfu,
  motherfucker, motherfuckers, motherfucking, mofo,
  shit, shits, shitty, bullshit, shithead, ass, asses, arse, asshole, assholes, arsehole, arseholes,
  jackass, dumbass, bastard, bastards, bitch, bitches, cunt, cunts, twat, twats,
  dick, dicks, dickhead, dickheads, cock, cocks, cocksucker, prick, pricks, pussy, pussies,
  wank, wanker, wankers, whore, whores, slut, sluts, blowjob, porn, rape, raped, rapist,
  nigger, niggers, nigga, niggas, faggot, faggots, tranny, paki, pakis, retard, retards,
  idiot, idiots, moron, morons, scum, scumbag, kys, kill yourself, hang yourself, go die,
  hope you die, i will kill you, go to hell, i hate you, you stupid, you are stupid, youre stupid,
  you are a stupid
`;

const HINGLISH = `
  madarchod, madarchood, maderchod, motherchod, madar chod, mkc, bc mc, mc bc,
  behenchod, bhenchod, behnchod, bahenchod, banchod, benchod, behen chod, bhen chod, betichod,
  chutiya, chutiye, chutiyo, chutiyapa, chutia, chutya, chodu, chudai, ki chut, ki choot,
  gaand, gand, gandu, gaandu, lund, lauda, laude, lavda, lavde, lawda, lawde, loda, lodu, bkl,
  bhosda, bhosdi, bhosdike, bhosadike, bhosdiwale, bhosdk, bsdk, randi, randwa,
  harami, haramkhor, haramzada, haramzade, haramzadi, haramjada, kamina, kamine,
  kutta, kutte, kutiya, suar, jhaat, jhant, jhaatu, jhantu, tatti, bhadwa, bhadwe, bhadva,
  chhinal, teri maa ki, teri ma ki, teri behen ki, maa chuda, maa chudao
`;

const HINDI = `
  मादरचोद, बहनचोद, भेनचोद, बेटीचोद, चूतिया, चुतिया, चूतिये, चूत, गांड, गांडू, लंड, लौड़ा, लौड़े, लोडू,
  भोसड़ा, भोसड़ी, भोसड़ीके, रंडी, हरामी, हरामखोर, हरामजादा, हरामजादे, कमीना, कमीने,
  कुत्ता, कुत्ते, कुतिया, झाटू, भड़वा, भड़वे, तेरी मां की, तेरी मां का
`;

export const BLOCKLIST = [ENGLISH, HINGLISH, HINDI].flatMap((list) =>
  list.split(',').map((entry) => entry.trim()),
);

/** Innocent words that look like a word from the list with a letter repeated ("raped"). */
export const INNOCENT = ['assess', 'rapped', 'pakki'];
