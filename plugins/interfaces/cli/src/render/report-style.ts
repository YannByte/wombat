// Static styles only. The exported page works without scripts, network or a server.
export const reportStyle=`
*{box-sizing:border-box}
:root{color-scheme:light;--ink:#173832;--muted:#506963;--line:#d5e1db;--risk:#9b341c;--gain:#126349}
body{margin:0;background:#f5f7f4;color:var(--ink);font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
main{max-width:66rem;margin:auto;padding:clamp(1rem,4vw,3rem)}
header{border-bottom:1px solid var(--line);padding-bottom:1rem}
header>small{letter-spacing:.05em;font-weight:700}
h1,h2,h3,p{margin:.45rem 0}
h1{font-size:clamp(1.7rem,4vw,2.6rem);line-height:1.2}
h2{font-size:1.35rem;margin-top:1.7rem}
h3{font-size:1.05rem}
a{color:#075f55;text-underline-offset:.18em}
small,.muted,summary{color:var(--muted);font-size:.9rem}
summary{cursor:pointer}
.decision{font-size:1.1rem;font-weight:650}
.risk a{color:inherit}
:focus-visible{outline:3px solid #075f55;outline-offset:.2rem}
pre,code{font: .91em/1.55 ui-monospace,monospace;white-space:pre-wrap;unicode-bidi:isolate}
nav{display:flex;flex-wrap:wrap;gap:.65rem 1.35rem;margin-block:1rem .3rem;font-weight:600}
article>h2:first-child{margin-top:0;font-size:1.2rem}
.duet{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.5rem;margin-block:1rem}
.duet .side{display:block;color:var(--muted);font-size:.9rem;margin-bottom:.3rem}
.duet>div+div{border-left:1px solid var(--line);padding-left:1.5rem}
.step{padding-block:.65rem;border-top:1px solid var(--line)}
.row:has(>.risk){background:#fff4ee;border-left:4px solid #b84221}
.row:has(>.gain){border-left:4px solid #188064}
.step small{display:block}
.row:last-child{border-bottom-left-radius:13px;border-bottom-right-radius:13px}
article>code{display:block;margin:.3rem 0 1rem}
article>.duet{padding-top:1rem;border-top:1px solid var(--line)}
.muted code{color:var(--ink)}
@media(max-width:480px){
.duet{grid-template-columns:1fr;gap:.75rem}
.duet>div+div{padding-left:0;border:0}
}
details{margin:.6rem 0}
details code{display:block;margin:.35rem 0;white-space:pre-wrap}
article,section,.matrix{background:white;border:1px solid var(--line);border-radius:14px;margin:.8rem 0}
article,section{padding:1rem 1.25rem}
.row{display:grid;grid-template-columns:1.25fr 1fr 1fr 1.1fr;align-items:center;gap:1rem;padding:1rem;border-top:1px solid var(--line)}
.row:first-child,.row.head+.row{border-top:0}
.row.head{font-weight:650;font-size:.9rem;color:var(--muted);padding-block:.75rem}
.row small{display:block}
.bar{display:flex;align-items:center;gap:.55rem}
.track{background:#edf1ef;border-radius:6px;flex:1}
.fill{display:block;background:#718981;border-radius:6px;height:.55rem}
.risk{color:var(--risk)}.gain{color:var(--gain)}
.risk .fill{background:#c14b2c}.gain .fill{background:#188064}
:target{outline:3px solid #be8727;background:#fffae9;scroll-margin-block:1rem}
.round{padding-block:1rem;border-top:1px solid var(--line)}
.edit{border-left:3px solid #b4c6bd;padding-left:.9rem;margin-block:.8rem}
.edit a{display:inline-block}.edit code{display:block;white-space:pre-wrap}
.pair{display:flex;gap:.5rem;flex-wrap:wrap}
.pair b{min-width:5rem}
.row .side{display:none}
@media(max-width:650px){
.row{grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem}
.row.head{display:none}
.row>:first-child,.row>:last-child{grid-column:1/-1}
.row .side{display:block}
article,section{padding:.9rem}
.bar{gap:.35rem}
.round .pair{display:block}.round .pair b{display:block}
}
`;
