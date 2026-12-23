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
details{margin:.6rem 0}
details code{display:block;margin:.35rem 0;white-space:pre-wrap}
article,section,.matrix{background:white;border:1px solid var(--line);border-radius:14px;margin:.8rem 0}
article,section{padding:1rem 1.25rem}
.row{display:grid;grid-template-columns:1.25fr 1fr 1fr 1.1fr;align-items:center;gap:1rem;padding:1rem;border-top:1px solid var(--line)}
.row:first-child,.row.head+.row{border:0}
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
