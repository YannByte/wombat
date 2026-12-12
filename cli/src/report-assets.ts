export const reportStyle=`
:root{--bg:#f7f8fa;--paper:#fff;--line:#e3e6ee;--ink:#151923;--muted:#535c70;--accent:#2563eb;--green:#15803d;--warn:#b91c1c;--amber:#995500;--tint:#eff5ff;color-scheme:light}
:root.dark{--bg:#10131a;--paper:#191e29;--line:#30394c;--ink:#eff4ff;--muted:#a9b5cb;--accent:#88b4ff;--green:#70d9a0;--warn:#ff9898;--amber:#f5ba60;--tint:#1f304d;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.wrap{max-width:1480px;margin:auto;padding:0 3.5vw 48px}
.bar{background:var(--paper);border-bottom:1px solid var(--line)}
.bar .wrap,.tools,header:not(.bar),.ring,.verdict,.gate-cmd{display:flex;align-items:center;gap:12px}
.bar .wrap{height:60px;padding-bottom:0;color:var(--muted)}.bar b{font-size:17px;color:var(--ink);letter-spacing:-.04em}
time{margin-left:auto;font:12px ui-monospace,monospace}#theme{font-size:18px;line-height:1}
h1,h2{letter-spacing:-.025em;line-height:1.35}h1{margin:26px 0 6px;font-size:24px}h2{font-size:19px;margin:0}h3{font-size:14px}
small,.scope,.stats span,summary,aside header,.note{color:var(--muted);font-size:13px}.note{margin:6px 0 10px}
code{font:12px ui-monospace,monospace;background:var(--bg);border:1px solid var(--line);border-radius:5px;padding:1px 6px;color:var(--ink)}
button,input{font:inherit;color:inherit;border:1px solid var(--line);border-radius:7px;padding:8px 12px;background:var(--paper);cursor:pointer;overflow-wrap:anywhere}
button:hover,button[aria-current=true],button[aria-pressed=true]{background:var(--tint);border-color:var(--accent);color:var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.stats,aside,article,.gate,.triggers>section,details,.verdict,#empty{background:var(--paper);border:1px solid var(--line);border-radius:12px}
.verdict{margin-top:14px;padding:11px 16px;font-weight:500}
.verdict.bad{border-color:color-mix(in srgb,var(--warn) 45%,var(--line));background:color-mix(in srgb,var(--warn) 6%,var(--paper));color:var(--warn)}
.verdict.unknown{border-color:color-mix(in srgb,var(--amber) 45%,var(--line));background:color-mix(in srgb,var(--amber) 7%,var(--paper));color:var(--amber)}
.verdict.good{border-color:color-mix(in srgb,var(--green) 40%,var(--line));background:color-mix(in srgb,var(--green) 6%,var(--paper));color:var(--green)}
.verdict.gate{border-color:color-mix(in srgb,var(--accent) 45%,var(--line));background:var(--tint);color:var(--accent)}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex-shrink:0;background:var(--muted)}
.dot.good{background:var(--green)}.dot.bad{background:var(--warn)}.dot.unknown,.dot.stale{background:var(--amber)}.dot.gate{background:var(--accent)}
.stats,.triggers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(174px,100%),1fr));gap:10px;margin-top:16px}
.stats{padding:18px 0;gap:0}.stats>div{padding:0 18px;align-content:center;min-width:0}
.stats>div+div{border-left:1px solid var(--line)}.stats svg{display:block;color:var(--accent);max-width:100%;flex-shrink:0;margin:4px 0}
.stats span{font-size:12px}.stats strong{display:block;font-size:22px;line-height:1.45}.ring text{font-weight:650;font-size:16px;fill:var(--ink)}
.delta-up{color:var(--amber)}.delta-down{color:var(--green)}
.triggers{grid-template-columns:repeat(auto-fit,minmax(min(236px,100%),1fr))}
.triggers>section{padding:14px}.triggers section div{display:grid;grid-template-columns:auto minmax(40px,1fr) auto;gap:10px;align-items:center;margin:8px 0;font-size:13px}
details{padding:12px 18px;margin-top:12px}summary{cursor:pointer}
.diff-drawer summary{display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:600;color:var(--ink)}
.tree{width:100%;max-width:960px;margin:12px auto 4px;display:block}.tree g[data-card]{cursor:pointer}.tree g[data-card]:hover rect{fill:var(--tint)}.tree text{font-size:12.5px}
.gate{margin-top:14px;border-color:var(--accent);padding:14px 18px;display:grid;gap:8px}.gate-cmd pre{margin:0;flex:1}
.tools,header:not(.bar){justify-content:space-between}.tools{margin:20px 0 12px;flex-wrap:wrap}.tools div{display:flex;gap:6px;flex-wrap:wrap}.tools b{margin-left:5px;font-size:12px}
input{cursor:text;width:min(100%,278px)}main{display:grid;grid-template-columns:minmax(250px,26%) minmax(0,1fr);gap:16px}
aside{align-self:start;overflow:hidden}aside header{padding:13px 16px;border-bottom:1px solid var(--line);font-weight:600}
nav{max-height:65vh;overflow:auto;padding:6px}nav button{width:100%;border-color:transparent;text-align:left;padding:11px 10px}
nav button:not([hidden]){display:flex;align-items:center;justify-content:space-between;gap:8px}
.item-label{display:flex;align-items:center;gap:8px;min-width:0}
.pill{font-weight:600;color:var(--muted);background:color-mix(in srgb,currentColor 10%,var(--paper));font-size:12px;padding:3px 9px;border-radius:20px;max-width:50%;flex-shrink:0}
.good,.plus{color:var(--green)}.bad,.minus{color:var(--warn)}.unknown,.stale{color:var(--amber)}
article{padding:20px}article header{padding-bottom:14px;border-bottom:1px solid var(--line)}
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(295px,100%),1fr));gap:12px;margin-top:16px}
.sides section{border:1px solid var(--line);border-radius:9px;min-width:0;overflow:hidden}.sides section+section{border-color:color-mix(in srgb,var(--accent) 40%,var(--line))}
.sides h3{padding:10px 14px;margin:0;background:var(--bg)}.sides section+section h3{background:var(--tint);color:var(--accent)}
pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:14px;background:var(--bg);border-radius:8px;font:13px/1.7 ui-monospace,monospace;max-height:60vh;overflow:auto}
.body{background:transparent;margin:0;font:14px/1.75 system-ui,sans-serif}.quote{margin:12px 12px 0;max-width:calc(100% - 24px);text-align:left;color:var(--accent)}
mark{background:color-mix(in srgb,var(--amber) 28%,var(--paper));color:var(--ink);padding:1px 4px;border-radius:4px;box-shadow:inset 0 -1.5px 0 var(--amber)}
.diff span{display:inline-block;width:100%;padding:0 4px}.plus,.minus{background:color-mix(in srgb,currentColor 9%,var(--paper))}.diff .meta{color:var(--muted);font-weight:600;background:color-mix(in srgb,var(--line) 45%,transparent)}
.copy{background:var(--accent);color:var(--paper);font-weight:600;border-color:var(--accent);flex-shrink:0}
#empty{padding:36px 20px;text-align:center;color:var(--muted)}#empty p{margin:0 0 12px}
@media(max-width:800px){main{display:block}nav{max-height:200px}aside{margin-bottom:12px}time{display:none}#theme{margin-left:auto}.tools input{width:100%}.stats{grid-template-columns:1fr 1fr;row-gap:14px}.stats>div{padding:0 10px}.ring svg{width:52px}.stats strong{font-size:18px}article{padding:14px}h1{font-size:20px}.gate-cmd{flex-wrap:wrap}.gate-cmd pre{flex-basis:100%}}
`;

export const reportScript=`
const all=s=>[...document.querySelectorAll(s)],buttons=all('nav button'),cards=all('article'),tabs=all('[data-filter]');
const input=document.querySelector('input'),theme=document.getElementById('theme'),reset=document.getElementById('reset');
let selected=0,filter='all';
theme.onclick=()=>document.documentElement.classList.toggle('dark');
if(matchMedia('(prefers-color-scheme:dark)').matches)theme.click();
function select(i){
  selected=i;
  cards.forEach((card,n)=>{card.hidden=i!==n;buttons[n].setAttribute('aria-current',String(i===n))});
  document.getElementById('empty').hidden=i!==-1;
}
function update(){
  const q=input.value.trim().toLowerCase();
  buttons.forEach(b=>b.hidden=(filter!=='all'&&filter!==b.dataset.group)||!(b.textContent+' '+b.dataset.status).toLowerCase().includes(q));
  tabs.forEach(b=>b.setAttribute('aria-pressed',String(filter===b.dataset.filter)));
  select(buttons.findIndex(b=>!b.hidden));
}
tabs.forEach(b=>b.onclick=()=>{filter=b.dataset.filter;update()});
buttons.forEach((b,n)=>b.onclick=()=>select(n));
input.oninput=update;
if(reset)reset.onclick=()=>{input.value='';filter='all';update()};
all('[data-card]').forEach(g=>{
  const activate=()=>{input.value='';filter='all';update();select(Number(g.dataset.card));cards[selected].scrollIntoView({block:'nearest'})};
  g.onclick=activate;
  g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate()}};
});
document.onkeydown=e=>{
  if(e.target===input||e.metaKey||e.altKey||e.ctrlKey)return;
  if(e.key==='d')theme.click();
  if(!['j','k'].includes(e.key))return;
  const visible=buttons.filter(b=>!b.hidden);
  if(visible.length){
    const next=visible[(visible.indexOf(buttons[selected])+(e.key==='j'?1:-1)+visible.length)%visible.length];
    next.click();next.scrollIntoView({block:'nearest'});
  }
};
all('.quote').forEach(b=>b.onclick=()=>{
  const pre=b.parentNode.querySelector('.body'),text=pre.textContent,i=text.indexOf(b.textContent);
  if(i<0)return;
  const mark=document.createElement('mark');mark.textContent=b.textContent;
  pre.replaceChildren(text.slice(0,i),mark,text.slice(i+b.textContent.length));mark.scrollIntoView({block:'center'});
});
all('.copy').forEach(b=>b.onclick=async()=>{
  const pre=b.previousElementSibling;
  clearTimeout(b._t);
  try{await navigator.clipboard.writeText(pre.textContent);b.textContent=b.dataset.done}
  catch{const range=document.createRange();range.selectNodeContents(pre);const s=getSelection();s.removeAllRanges();s.addRange(range);b.textContent=b.dataset.manual}
  b._t=setTimeout(()=>{b.textContent=b.dataset.label},2000);
});
`;
