#!/bin/sh
set -eu

repo="YannByte/wombat"
version="latest"
prefix="${WOMBAT_INSTALL_PREFIX:-$HOME/.local}"
base_url=""
modify_path=1
install_plugin_requested=0
plugin_only=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --version) version=${2:?missing version}; shift 2 ;;
    --prefix) prefix=${2:?missing prefix}; shift 2 ;;
    --base-url) base_url=${2:?missing base URL}; shift 2 ;;
    --no-modify-path) modify_path=0; shift ;;
    --plugin) install_plugin_requested=1; shift ;;
    --plugin-only) install_plugin_requested=1; plugin_only=1; shift ;;
    -h|--help) echo "Usage: install.sh [--version VERSION|latest] [--prefix PATH] [--base-url URL] [--no-modify-path] [--plugin|--plugin-only]"; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

install_root="$prefix/lib/wombat"
bin_dir="$prefix/bin"
launcher="$bin_dir/wombat"
if [ "$plugin_only" -eq 1 ]; then
    [ "$version" = latest ] && [ -z "$base_url" ] || { echo "--plugin-only uses the current installed version; omit --version and --base-url" >&2; exit 2; }
  [ -f "$install_root/.managed-by-wombat" ] && [ ! -L "$install_root" ] && [ ! -L "$install_root/current.txt" ] || { echo "A managed Wombat installation is required for --plugin-only" >&2; exit 1; }
  [ "$(wc -c < "$install_root/current.txt")" -le 128 ] || { echo "Invalid Wombat installation pointer" >&2; exit 1; }
  IFS= read -r release_id < "$install_root/current.txt"
  case "$release_id" in *[!0-9A-Za-z._-]*|''|.|..) echo "Invalid Wombat installation pointer" >&2; exit 1 ;; esac
  destination="$install_root/versions/$release_id"
  [ -x "$destination/runtime/node" ] && [ -f "$destination/lib/wombat.js" ] && [ -f "$destination/release.json" ] && [ ! -L "$destination" ] || { echo "The current Wombat runtime is incomplete; reinstall it before retrying the plugin" >&2; exit 1; }
  "$destination/runtime/node" -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1]));if(r.format!==1||typeof r.version!=="string"||!/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(r.version)||!/^[0-9a-f]{40}$/.test(r.source)||!/^[0-9a-f]{64}$/.test(r.sourceSha256)||r.version+"-"+r.source.slice(0,12)+"-"+r.sourceSha256.slice(0,12)!==process.argv[2])process.exit(2)' "$destination/release.json" "$release_id"
  echo "Reusing the current Wombat runtime for plugin installation."
else
command -v curl >/dev/null 2>&1 || { echo "curl is required" >&2; exit 1; }
command -v tar >/dev/null 2>&1 || { echo "tar is required" >&2; exit 1; }
download() {
  curl -fL --http1.1 --retry 3 --retry-all-errors --retry-delay 2 --connect-timeout 15 "$1" -o "$2"
}
case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) echo "This installer supports macOS and Linux; use install.ps1 on Windows" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64) arch=x64 ;;
  *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac
target="$os-$arch"
archive="wombat-$target.tar.gz"
if [ "$version" = latest ]; then
  base="https://github.com/$repo/releases/latest/download"
else
  case "$version" in v*) tag=$version ;; *) tag="v$version" ;; esac
  base="https://github.com/$repo/releases/download/$tag"
fi
[ -z "$base_url" ] || base=${base_url%/}

tmp=$(mktemp -d "${TMPDIR:-/tmp}/wombat-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
download "$base/$archive" "$tmp/$archive"
download "$base/SHA256SUMS" "$tmp/SHA256SUMS"
expected=$(awk -v file="$archive" '$2 == file {print $1}' "$tmp/SHA256SUMS")
[ -n "$expected" ] || { echo "Checksum not found for $archive" >&2; exit 1; }
if command -v sha256sum >/dev/null 2>&1; then actual=$(sha256sum "$tmp/$archive" | awk '{print $1}')
else actual=$(shasum -a 256 "$tmp/$archive" | awk '{print $1}'); fi
[ "$actual" = "$expected" ] || { echo "Checksum mismatch for $archive" >&2; exit 1; }
tar -tzf "$tmp/$archive" | awk 'BEGIN { ok=1 } $0 !~ /^wombat\/?/ || $0 ~ /(^|\/)\.\.(\/|$)/ || $0 ~ /^\// { ok=0 } END { exit ok ? 0 : 1 }' || { echo "Unsafe path in $archive" >&2; exit 1; }
tar -tvzf "$tmp/$archive" | awk 'substr($1,1,1) != "-" && substr($1,1,1) != "d" { bad=1 } END { exit bad ? 1 : 0 }' || { echo "Links or special files are not allowed in $archive" >&2; exit 1; }
tar -xzf "$tmp/$archive" -C "$tmp"

payload="$tmp/wombat"
runtime="$payload/runtime/node"
[ -x "$runtime" ] && [ -f "$payload/lib/wombat.js" ] && [ -f "$payload/release.json" ] || { echo "Invalid Wombat archive" >&2; exit 1; }
release_id=$("$runtime" -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1]));if(r.format!==1||r.target!==process.argv[2]||!/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(r.version)||!/^[0-9a-f]{40}$/.test(r.source)||!/^[0-9a-f]{64}$/.test(r.sourceSha256))process.exit(2);process.stdout.write(r.version+"-"+r.source.slice(0,12)+"-"+r.sourceSha256.slice(0,12))' "$payload/release.json" "$target")
[ -n "$release_id" ] || { echo "Invalid Wombat release identity" >&2; exit 1; }

install_root="$prefix/lib/wombat"
versions="$install_root/versions"
bin_dir="$prefix/bin"
launcher="$bin_dir/wombat"
marker="$install_root/.managed-by-wombat"
mkdir -p "$prefix/lib" "$bin_dir"
if [ -e "$install_root" ] && [ ! -f "$marker" ]; then echo "Refusing to replace an unmanaged directory: $install_root" >&2; exit 1; fi
if [ -e "$launcher" ] && ! grep -q 'managed GitHub installation' "$launcher" 2>/dev/null; then echo "Refusing to replace an unmanaged command: $launcher" >&2; exit 1; fi
mkdir -p "$versions"
destination="$versions/$release_id"
if [ ! -e "$destination" ]; then mv "$payload" "$destination"; fi
printf '%s\n' 'managed GitHub installation' > "$marker"
printf '%s\n' "$release_id" > "$install_root/.current-$$"
mv -f "$install_root/.current-$$" "$install_root/current.txt"
cat > "$launcher" <<'EOF'
#!/bin/sh
# Wombat managed GitHub installation
set -eu
case "$0" in */*) WOMBAT_SCRIPT_DIR=${0%/*} ;; *) WOMBAT_SCRIPT_DIR=. ;; esac
WOMBAT_ROOT=$(CDPATH= cd -- "$WOMBAT_SCRIPT_DIR/../lib/wombat" && pwd)
WOMBAT_INSTALL_ROOT="$WOMBAT_ROOT"
WOMBAT_ENDPOINT_FILE="$WOMBAT_ROOT/endpoint.json"
export WOMBAT_INSTALL_ROOT WOMBAT_ENDPOINT_FILE
IFS= read -r WOMBAT_RELEASE < "$WOMBAT_ROOT/current.txt"
case "$WOMBAT_RELEASE" in *[!0-9A-Za-z._-]*|'') echo "Invalid Wombat installation" >&2; exit 1 ;; esac
exec "$WOMBAT_ROOT/versions/$WOMBAT_RELEASE/runtime/node" "$WOMBAT_ROOT/versions/$WOMBAT_RELEASE/lib/wombat.js" "$@"
EOF
chmod 755 "$launcher"

installed_version=$("$launcher" --version --json | "$destination/runtime/node" -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>process.stdout.write(JSON.parse(s).version))')
echo "Installed Wombat $installed_version for $target"
configure_path() {
  case "${PATH:-}" in
    "$bin_dir"|"$bin_dir:"*) path_was_active=1 ;;
    *) path_was_active=0; PATH="$bin_dir${PATH:+:$PATH}"; export PATH ;;
  esac
  if [ "$modify_path" -eq 1 ] && [ "$prefix" = "$HOME/.local" ]; then
    shell_path=${SHELL:-}
    shell_name=${shell_path##*/}
    case "$shell_name" in
      zsh) profile="$HOME/.zshrc"; path_lines='# Wombat PATH
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) export PATH="$HOME/.local/bin:$PATH" ;;
esac' ;;
      bash) profile="$HOME/.bashrc"; path_lines='# Wombat PATH
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) export PATH="$HOME/.local/bin:$PATH" ;;
esac' ;;
      fish) profile="$HOME/.config/fish/config.fish"; path_lines='# Wombat PATH
fish_add_path "$HOME/.local/bin"' ;;
      *) profile="$HOME/.profile"; path_lines='# Wombat PATH
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) export PATH="$HOME/.local/bin:$PATH" ;;
esac' ;;
    esac
    mkdir -p "${profile%/*}"
    if [ ! -f "$profile" ] || ! grep -Fq '# Wombat PATH' "$profile"; then
      printf '\n%s\n' "$path_lines" >> "$profile"
      echo "Added $bin_dir to PATH in $profile."
    fi
  elif [ "$path_was_active" -eq 0 ]; then
    echo "Add $bin_dir to PATH for future commands."
  fi
}
configure_path
fi
install_plugin() {
  [ "$install_plugin_requested" -eq 1 ] || return 0
  "$destination/runtime/node" --input-type=commonjs - "$destination/lib/skill" <<'WOMBAT_PLUGIN_BOOTSTRAP'
// BEGIN generated Wombat plugin bootstrap
/* Bundled dependency notices
cross-spawn@7.1.1
The MIT License (MIT)

Copyright (c) 2018 Made With MOXY Lda <hello@moxy.studio>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

isexe@2.0.0
The ISC License

Copyright (c) Isaac Z. Schlueter and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

path-key@3.1.1
MIT License

Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

shebang-command@2.0.0
MIT License

Copyright (c) Kevin Mårtensson <kevinmartensson@gmail.com> (github.com/kevva)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

shebang-regex@3.0.0
MIT License

Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

which@2.0.2
The ISC License

Copyright (c) Isaac Z. Schlueter and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

*/
"use strict";var lt=Object.create;var M=Object.defineProperty;var ct=Object.getOwnPropertyDescriptor;var ut=Object.getOwnPropertyNames;var dt=Object.getPrototypeOf,pt=Object.prototype.hasOwnProperty;var x=(e,t)=>()=>(t||e((t={exports:{}}).exports,t),t.exports),ft=(e,t)=>{for(var n in t)M(e,n,{get:t[n],enumerable:!0})},se=(e,t,n,o)=>{if(t&&typeof t=="object"||typeof t=="function")for(let r of ut(t))!pt.call(e,r)&&r!==n&&M(e,r,{get:()=>t[r],enumerable:!(o=ct(t,r))||o.enumerable});return e};var K=(e,t,n)=>(n=e!=null?lt(dt(e)):{},se(t||!e||!e.__esModule?M(n,"default",{value:e,enumerable:!0}):n,e)),mt=e=>se(M({},"__esModule",{value:!0}),e);var de=x((Qt,ue)=>{ue.exports=ce;ce.sync=gt;var ae=require("fs");function ht(e,t){var n=t.pathExt!==void 0?t.pathExt:process.env.PATHEXT;if(!n||(n=n.split(";"),n.indexOf("")!==-1))return!0;for(var o=0;o<n.length;o++){var r=n[o].toLowerCase();if(r&&e.substr(-r.length).toLowerCase()===r)return!0}return!1}function le(e,t,n){return!e.isSymbolicLink()&&!e.isFile()?!1:ht(t,n)}function ce(e,t,n){ae.stat(e,function(o,r){n(o,o?!1:le(r,e,t))})}function gt(e,t){return le(ae.statSync(e),e,t)}});var ge=x((en,he)=>{he.exports=fe;fe.sync=yt;var pe=require("fs");function fe(e,t,n){pe.stat(e,function(o,r){n(o,o?!1:me(r,t))})}function yt(e,t){return me(pe.statSync(e),t)}function me(e,t){return e.isFile()&&wt(e,t)}function wt(e,t){var n=e.mode,o=e.uid,r=e.gid,s=t.uid!==void 0?t.uid:process.getuid&&process.getuid(),l=t.gid!==void 0?t.gid:process.getgid&&process.getgid(),p=parseInt("100",8),w=parseInt("010",8),c=parseInt("001",8),f=p|w,i=n&c||n&w&&r===l||n&p&&o===s||n&f&&s===0;return i}});var we=x((nn,ye)=>{var tn=require("fs"),B;process.platform==="win32"||global.TESTING_WINDOWS?B=de():B=ge();ye.exports=J;J.sync=Et;function J(e,t,n){if(typeof t=="function"&&(n=t,t={}),!n){if(typeof Promise!="function")throw new TypeError("callback not provided");return new Promise(function(o,r){J(e,t||{},function(s,l){s?r(s):o(l)})})}B(e,t||{},function(o,r){o&&(o.code==="EACCES"||t&&t.ignoreErrors)&&(o=null,r=!1),n(o,r)})}function Et(e,t){try{return B.sync(e,t||{})}catch(n){if(t&&t.ignoreErrors||n.code==="EACCES")return!1;throw n}}});var ke=x((rn,ve)=>{var D=process.platform==="win32"||process.env.OSTYPE==="cygwin"||process.env.OSTYPE==="msys",Ee=require("path"),bt=D?";":":",be=we(),Se=e=>Object.assign(new Error(`not found: ${e}`),{code:"ENOENT"}),xe=(e,t)=>{let n=t.colon||bt,o=e.match(/\//)||D&&e.match(/\\/)?[""]:[...D?[process.cwd()]:[],...(t.path||process.env.PATH||"").split(n)],r=D?t.pathExt||process.env.PATHEXT||".EXE;.CMD;.BAT;.COM":"",s=D?r.split(n):[""];return D&&e.indexOf(".")!==-1&&s[0]!==""&&s.unshift(""),{pathEnv:o,pathExt:s,pathExtExe:r}},Ce=(e,t,n)=>{typeof t=="function"&&(n=t,t={}),t||(t={});let{pathEnv:o,pathExt:r,pathExtExe:s}=xe(e,t),l=[],p=c=>new Promise((f,i)=>{if(c===o.length)return t.all&&l.length?f(l):i(Se(e));let a=o[c],b=/^".*"$/.test(a)?a.slice(1,-1):a,h=Ee.join(b,e),g=!b&&/^\.[\\\/]/.test(e)?e.slice(0,2)+h:h;f(w(g,c,0))}),w=(c,f,i)=>new Promise((a,b)=>{if(i===r.length)return a(p(f+1));let h=r[i];be(c+h,{pathExt:s},(g,R)=>{if(!g&&R)if(t.all)l.push(c+h);else return a(c+h);return a(w(c,f,i+1))})});return n?p(0).then(c=>n(null,c),n):p(0)},St=(e,t)=>{t=t||{};let{pathEnv:n,pathExt:o,pathExtExe:r}=xe(e,t),s=[];for(let l=0;l<n.length;l++){let p=n[l],w=/^".*"$/.test(p)?p.slice(1,-1):p,c=Ee.join(w,e),f=!w&&/^\.[\\\/]/.test(e)?e.slice(0,2)+c:c;for(let i=0;i<o.length;i++){let a=f+o[i];try{if(be.sync(a,{pathExt:r}))if(t.all)s.push(a);else return a}catch{}}}if(t.all&&s.length)return s;if(t.nothrow)return null;throw Se(e)};ve.exports=Ce;Ce.sync=St});var Ie=x((on,X)=>{"use strict";var Ae=(e={})=>{let t=e.env||process.env;return(e.platform||process.platform)!=="win32"?"PATH":Object.keys(t).reverse().find(o=>o.toUpperCase()==="PATH")||"Path"};X.exports=Ae;X.exports.default=Ae});var Ne=x((sn,Oe)=>{"use strict";var Pe=require("path"),xt=ke(),Ct=Ie();function vt(e){let t=Object.keys(e).find(n=>n.toUpperCase()==="PATHEXT");return t?e[t]:void 0}function Le(e,t){let n=e.options.env||process.env,o=process.cwd(),r=e.options.cwd!=null,s=r&&process.chdir!==void 0&&!process.chdir.disabled;if(s)try{process.chdir(e.options.cwd)}catch{}let l;try{l=xt.sync(e.command,{path:n[Ct({env:n})],pathExt:t?Pe.delimiter:vt(n)})}catch{}finally{s&&process.chdir(o)}return l&&(l=Pe.resolve(r?e.options.cwd:"",l)),l}function kt(e){return Le(e)||Le(e,!0)}Oe.exports=kt});var _e=x((an,U)=>{"use strict";var At=/([()\][!^"`<>&|;, *?])/g,It=/[\r\n]/;function G(e){if(It.test(e))throw new TypeError("The command and its arguments cannot contain line breaks when executed through cmd.exe")}function V(e){return e.replace(/%/g,"%%cd:~,%")}function Te(e,t){let n='"',o=0;for(let r of e){if(r==="\\"){o+=1;continue}r==='"'?n+="\\".repeat(o*2)+t:n+="\\".repeat(o)+r,o=0}return`${n}${"\\".repeat(o*2)}"`}function Pt(e){return G(e),`"${V(e)}"`}function Lt(e){return e=`${e}`,G(e),e=Te(e,'\\"'),e=V(e.replace(At,"^$1")),e}function Ot(e){return G(e),`"${V(e)}"`}function Nt(e){return e=`${e}`,G(e),V(Te(e,'""'))}U.exports.command=Pt;U.exports.argument=Lt;U.exports.batchCommand=Ot;U.exports.batchArgument=Nt});var je=x((ln,Re)=>{"use strict";Re.exports=/^#!(.*)/});var $e=x((cn,De)=>{"use strict";var Tt=je();De.exports=(e="")=>{let t=e.match(Tt);if(!t)return null;let[n,o]=t[0].replace(/#! ?/,"").split(" "),r=n.split("/").pop();return r==="env"?o:o?`${r} ${o}`:r}});var Fe=x((un,Ue)=>{"use strict";var Z=require("fs"),_t=$e();function Rt(e){let n=Buffer.alloc(150),o;try{o=Z.openSync(e,"r"),Z.readSync(o,n,0,150,0)}catch{}finally{if(o!==void 0)try{Z.closeSync(o)}catch{}}return _t(n.toString())}Ue.exports=Rt});var Ve=x((dn,Ge)=>{"use strict";var jt=require("path"),Y=Ne(),W=_e(),Dt=Fe(),$t=process.platform==="win32",Ut=/\.(?:com|exe)$/i,Me=/\.(?:bat|cmd)$/i,Be=/[.\s]+$/;function Ft(e){e.file=Y(e);let t=e.file&&Dt(e.file);return t?(e.args.unshift(e.file),e.command=t,Y(e)):e.file}function Mt(e,t){if(t)return Me.test(t.replace(Be,""));let n=e.command.replace(Be,""),o=n!==e.command?Y(Object.assign({},e,{command:n})):null;return Me.test(o||n)}function Bt(e){if(!$t)return e;e.command=e.command.replace(/"/g,"");let t=Ft(e),n=!Ut.test(t);if(e.options.forceShell||n){e.command=jt.normalize(e.command),Mt(e,t)?(e.command=W.batchCommand(e.command),e.args=e.args.map(r=>W.batchArgument(r))):(e.command=W.command(e.command),e.args=e.args.map(r=>W.argument(r)));let o=[e.command].concat(e.args).join(" ");e.args=["/d","/e:on","/v:off","/s","/c",`"${o}"`],e.command=process.env.comspec||"cmd.exe",e.options.windowsVerbatimArguments=!0}return e}function Gt(e,t,n){t&&!Array.isArray(t)&&(n=t,t=null),t=t?t.slice(0):[],n=Object.assign({},n);let o={command:e,args:t,options:n,file:void 0,original:{command:e,args:t}};return n.shell?o:Bt(o)}Ge.exports=Gt});var He=x((pn,qe)=>{"use strict";var Q=process.platform==="win32";function ee(e,t){return Object.assign(new Error(`${t} ${e.command} ENOENT`),{code:"ENOENT",errno:"ENOENT",syscall:`${t} ${e.command}`,path:e.command,spawnargs:e.args})}function Vt(e,t){if(!Q)return;let n=e.emit;e.emit=function(o,r){if(o==="exit"){let s=We(r,t);if(s)return n.call(e,"error",s)}return n.apply(e,arguments)}}function We(e,t){return Q&&e===1&&!t.file?ee(t.original,"spawn"):null}function Wt(e,t){return Q&&e===1&&!t.file?ee(t.original,"spawnSync"):null}qe.exports={hookChildProcess:Vt,verifyENOENT:We,verifyENOENTSync:Wt,notFoundError:ee}});var Je=x((fn,$)=>{"use strict";var ze=require("child_process"),te=Ve(),ne=He();function Ke(e,t,n){let o=te(e,t,n),r=ze.spawn(o.command,o.args,o.options);return ne.hookChildProcess(r,o),r}function qt(e,t,n){let o=te(e,t,n),r=ze.spawnSync(o.command,o.args,o.options);return r.error=r.error||ne.verifyENOENTSync(r.status,o),r}$.exports=Ke;$.exports.spawn=Ke;$.exports.sync=qt;$.exports._parse=te;$.exports._enoent=ne});var Zt={};ft(Zt,{installBundledPlugin:()=>nt});module.exports=mt(Zt);var E=require("node:fs"),C=K(require("node:path"),1),et=K(require("node:os"),1);var Xe=require("node:child_process"),Ze=K(Je(),1),q=require("node:fs"),T=require("node:fs");var re=require("node:timers/promises");function Ye(e){let t=/\n\[(stdout|stderr)\] /g,n=[...e.matchAll(t)];return n.map((o,r)=>o[1]==="stdout"?e.slice(o.index+o[0].length,n[r+1]?.index??e.length):"").join("")}async function Kt(e){if(!e.pid)return e.exitCode!==null||e.signalCode!==null;let n=(e.exitCode!==null||e.signalCode!==null)&&[e.stdin,e.stdout,e.stderr].every(o=>!o||o.closed)?Promise.resolve():new Promise(o=>e.once("close",()=>o()));if(process.platform==="win32"){let o=(0,Xe.spawnSync)("taskkill",["/PID",String(e.pid),"/T","/F"],{encoding:"utf8",timeout:5e3,maxBuffer:65536,windowsHide:!0});(o.error||o.status!==0)&&e.kill("SIGKILL")}else{try{process.kill(-e.pid,"SIGTERM")}catch{e.kill("SIGTERM")}await Promise.race([n,(0,re.setTimeout)(1e3)]);try{process.kill(-e.pid,"SIGKILL")}catch{e.exitCode===null&&e.signalCode===null&&e.kill("SIGKILL")}}return await Promise.race([n.then(()=>!0),(0,re.setTimeout)(3e3).then(()=>!1)])}async function Qe(e){let[t,...n]=e.command;if(!t)throw new Error("Command cannot be empty");let o=(0,T.openSync)(e.logFile,"wx",384);(0,T.writeSync)(o,`start=${new Date().toISOString()}
timeoutMs=${e.timeoutMs}
command=${JSON.stringify(e.command)}
`),(0,T.closeSync)(o);let r=(0,T.createWriteStream)(e.logFile,{flags:"a"}),s=(0,q.statSync)(e.logFile).size,l=!1,p=!1,w=!1,c=!1,f,i,a,b,h=new Promise(u=>{b=u}),g=(0,Ze.default)(t,n,{cwd:e.cwd,env:e.env,detached:process.platform!=="win32",stdio:["ignore","pipe","pipe"],windowsHide:!0}),R=new Promise(u=>g.once("close",P=>u({exitCode:P}))),v=u=>{u==="timeout"&&(l=!0),u==="output"&&(p=!0),u==="signal"&&(w=!0),a??=Kt(g),a.then(b)},L=()=>v("signal");e.signal?.addEventListener("abort",L,{once:!0}),e.signal?.aborted&&L();let N=setTimeout(()=>v("timeout"),e.timeoutMs),S=(u,P)=>{if(p||i)return;let I=Buffer.from(`
[${u}] `),j=e.maxBytes-s;if(j<=I.length||P.byteLength>j-I.length){let F=Buffer.from(`
[output budget exceeded; process terminated]
`);j>0&&r.write(F.subarray(0,j)),s=e.maxBytes,v("output");return}s+=I.length+P.byteLength,r.write(I),r.write(P)};g.stdout?.on("data",u=>S("stdout",u)),g.stderr?.on("data",u=>S("stderr",u)),g.once("error",u=>{f=u}),r.once("error",u=>{i=u,v("output")});let A,k=!1;try{A=await Promise.race([R,h.then(P=>{k=!P})])}finally{clearTimeout(N),e.signal?.removeEventListener("abort",L),a&&(c=!await a),(k||c)&&(g.stdout?.destroy(),g.stderr?.destroy()),await new Promise(u=>{r.closed?u():(r.once("finish",()=>u()),r.once("close",()=>u()),r.end())})}return{exitCode:A?.exitCode??g.exitCode,timedOut:l,outputLimit:p,interrupted:w,closeTimedOut:c,...i?{logError:i.message}:{},...f?{spawnError:f}:{}}}var d=e=>!!e&&typeof e=="object"&&!Array.isArray(e),_=class extends Error{code;recovery;constructor(t,n,o){super(n),this.code=t,this.recovery=o}},O=e=>typeof e=="string"&&/^[A-Z][A-Z0-9_]{0,63}$/.test(e)?e:void 0,oe=e=>"'"+e.replaceAll("'",process.platform==="win32"?"''":"'\\''")+"'";function Jt(e,t,n){let o=`Run only the read-only check: wombat system doctor --project ${oe(process.cwd())} --json. Do not reinstall the runtime.`,r=(i,a,b=o)=>new _(i,a,b);if(d(e)&&d(e.error)&&O(e.error.code))return r(O(e.error.code),"The installed CLI reported a verification error ["+O(e.error.code)+"].");if(!d(e)||e.outputVersion!==1&&e.outputVersion!==2||!d(e.discovery)||!Array.isArray(e.discovery.instances)||!Array.isArray(e.runtimeChecks))return r("SETUP_INVALID_RESPONSE","The verification response is invalid.");let s=e.discovery;if(s.status!=="available"&&s.errorCode!=="SKILL_PARSE_ERROR"){let i=O(s.errorCode)??{missing:"PLUGIN_NOT_DISCOVERED",disabled:"PLUGIN_DISABLED",ambiguous:"PLUGIN_AMBIGUOUS"}[String(s.status)]??"PLUGIN_DISCOVERY_UNAVAILABLE",a={LOCAL_ACCESS_DENIED:"Local permissions prevented Codex plugin discovery. Run the check in a terminal allowed to access Codex.",CODEX_DISCONNECTED:"Codex disconnected during plugin discovery.",CODEX_TIMEOUT:"Codex plugin discovery timed out.",SETUP_TIMEOUT:"Plugin discovery exceeded the setup deadline.",CANCELLED:"Plugin discovery did not complete before cancellation or the setup deadline.",SKILL_PARSE_ERROR:"Codex reported Skill parsing errors in this project.",PLUGIN_NOT_DISCOVERED:"Codex did not discover the installed Wombat Skill in this project.",PLUGIN_DISABLED:"The Wombat Skill is disabled in this project.",PLUGIN_AMBIGUOUS:"More than one Wombat Skill is enabled in this project."},b=["PLUGIN_DISABLED","PLUGIN_AMBIGUOUS","PLUGIN_NOT_DISCOVERED","SKILL_PARSE_ERROR"].includes(i)?"Check this project's plugin settings and Skill errors in Codex first. ":"";return r(i,a[i]??"Codex plugin discovery is unavailable.",b+o)}let l=Array.isArray(s.instances)?s.instances.filter(i=>d(i)&&i.enabled===!0):[],p=l.length===1&&d(l[0])?l[0]:null;if(!p||p.name!==t+":wombat"||typeof p.path!="string"||!C.default.isAbsolute(p.path))return r("PLUGIN_SELECTION_MISMATCH","Codex selected a different or ambiguous Wombat Skill.","Select one intended Wombat plugin in Codex. "+o);if(s.errorCode==="SKILL_PARSE_ERROR"&&Array.isArray(s.parseErrorPaths)&&s.parseErrorPaths.includes(p.path))return r("SKILL_PARSE_ERROR","Codex could not parse the selected Wombat Skill.");let w=e.runtimeChecks.filter(i=>d(i)&&i.path===p.path);if(w.length!==1||!d(w[0])){let i=Array.isArray(e.errorCodes)&&e.errorCodes.some(a=>["SETUP_TIMEOUT","CANCELLED"].includes(String(a)));return r(i?"SETUP_TIMEOUT":"PLUGIN_RUNTIME_CHECK_MISSING",i?"The setup deadline expired before runtime compatibility could be verified.":"No unique runtime check was returned for the discovered Wombat Skill.")}let c=w[0];if(c.status!=="compatible"){let i=["modified","incompatible","unmanaged"].includes(String(c.status))?"Repair only the plugin with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.":o;return r(O(c.errorCode)??{modified:"SKILL_RESOURCE_CHANGED",incompatible:"SKILL_RUNTIME_MISMATCH",unmanaged:"PLUGIN_UNMANAGED"}[String(c.status)]??"PLUGIN_RUNTIME_UNAVAILABLE",`The discovered Wombat Skill runtime check is ${["modified","incompatible","unmanaged","unavailable"].includes(String(c.status))?c.status:"invalid"}.`,i)}if(c.pluginVersion!==n.version){let i=typeof c.pluginVersion=="string"&&/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(c.pluginVersion)?c.pluginVersion:"unknown";return r("PLUGIN_VERSION_MISMATCH",`Expected plugin ${n.version}; Codex discovered ${i}.`,"Refresh only the plugin with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.")}if(c.skillContentHash!==n.skillContentHash)return r("PLUGIN_CONTENT_MISMATCH","The discovered Skill content differs from the installed runtime bundle.","Repair only the plugin with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.");let f=tt(e).installationChecks;if(Array.isArray(f)){let i=f.filter(a=>d(a)&&a.status==="fail").map(a=>d(a)?a.id:"").filter(Boolean);if(i.length)return r("INSTALLATION_CHECK_FAILED","The discovered Wombat bundle is compatible; local installation checks failed: "+i.join(", ")+".")}}function tt(e){if(!d(e))return{};let t=new Set(["available","unavailable","missing","disabled","ambiguous","compatible","modified","incompatible","unmanaged"]),n=r=>typeof r=="string"&&r.length<=4096&&!/[\x00-\x1f\x7f]/.test(r)?r:null,o=d(e.discovery)?e.discovery:{};return{discovery:{status:t.has(String(o.status))?o.status:null,errorCode:O(o.errorCode)??null,instances:Array.isArray(o.instances)?o.instances.slice(0,32).filter(d).map(r=>({name:n(r.name),path:n(r.path),enabled:r.enabled===!0})):[],parseErrorPaths:Array.isArray(o.parseErrorPaths)?o.parseErrorPaths.slice(0,32).map(n).filter(Boolean):[]},runtimeVersion:n(e.runtimeVersion),installationChecks:Array.isArray(e.installationChecks)?e.installationChecks.slice(0,16).filter(d).filter(r=>["installation","path","runtime","codex-source"].includes(String(r.id))&&["pass","warning","fail"].includes(String(r.status))).map(r=>({id:r.id,status:r.status})):[],runtimeChecks:Array.isArray(e.runtimeChecks)?e.runtimeChecks.slice(0,32).filter(d).map(r=>({path:n(r.path),status:t.has(String(r.status))?r.status:null,pluginVersion:n(r.pluginVersion),skillContentHash:typeof r.skillContentHash=="string"&&/^[a-f0-9]{64}$/.test(r.skillContentHash)?r.skillContentHash:null,missingCapabilities:Array.isArray(r.missingCapabilities)?r.missingCapabilities.slice(0,32).map(n).filter(Boolean):[],errorCode:O(r.errorCode)??null})):[],errorCodes:Array.isArray(e.errorCodes)?e.errorCodes.slice(0,32).map(O).filter(Boolean):[]}}function Xt(e){let t=C.default.join(e,".agents/plugins/marketplace.json"),n=(0,E.lstatSync)(t);if(!n.isFile()||n.isSymbolicLink()||n.size>65536)throw new Error("Invalid bundled plugin marketplace.");let o=JSON.parse((0,E.readFileSync)(t,"utf8"));if(!d(o)||o.name!=="wombat-local"||!Array.isArray(o.plugins))throw new Error("Invalid bundled plugin marketplace.");let r=o.plugins;if(r.length!==1||!["wombat"].every(s=>r.some(l=>d(l)&&l.name===s&&d(l.source)&&l.source.source==="local"&&l.source.path==="./plugin")))throw new Error("Invalid bundled plugin marketplace.")}async function nt(e,t={}){let n=C.default.resolve(e);Xt(n);let o=t.env??process.env,r=t.binary??o.WOMBAT_CODEX_BIN??"codex",s=/\.[cm]?js$/.test(r)?[process.execPath,r]:[r],l=(0,E.mkdtempSync)(C.default.join(et.default.tmpdir(),"wombat-plugin-install-")),p=new AbortController,w=()=>p.abort(),c=t.signal?AbortSignal.any([t.signal,p.signal]):p.signal,f="list",i=!1,a={},b=null;process.once("SIGINT",w),process.once("SIGTERM",w);try{let h=async(y,z,rt=s,ot=[0])=>{f=y;let ie=C.default.join(l,f+".log"),m=await Qe({command:[...rt,...z],cwd:process.cwd(),env:{...o,WOMBAT_CODEX_BIN:r},logFile:ie,timeoutMs:t.timeoutMs??2e4,maxBytes:1024*1024,signal:c});if(y==="verify"&&(b=m.exitCode,a={...a,verificationExitCode:m.exitCode}),m.exitCode===null||!ot.includes(m.exitCode)||m.timedOut||m.outputLimit||m.interrupted||m.closeTimedOut||m.spawnError||m.logError){let it=m.spawnError?"executable unavailable":m.timedOut?"timeout":m.outputLimit?"output limit":m.interrupted?"cancelled":m.closeTimedOut?"cleanup incomplete":m.logError?"log write failed":"exit "+m.exitCode,st=m.spawnError?("code"in m.spawnError?O(m.spawnError.code):void 0)??"EXECUTABLE_UNAVAILABLE":m.timedOut?"TIMEOUT":m.outputLimit?"OUTPUT_LIMIT":m.interrupted?"CANCELLED":m.closeTimedOut?"CLEANUP_INCOMPLETE":m.logError?"LOG_WRITE_FAILED":"COMMAND_FAILED",at=f==="verify"?`Run only the read-only check: wombat system doctor --project ${oe(process.cwd())} --json. Do not reinstall the runtime.`:"Retry only the plugin stage with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.";throw new _(st,`Codex plugin ${f} failed (${it}).`,at)}return Ye((0,E.readFileSync)(ie,"utf8"))},g=JSON.parse(await h("list",["plugin","list","--marketplace","wombat-local","--json"]));if(!d(g)||!Array.isArray(g.installed))throw new Error("Unrecognized Codex plugin list. Wombat is installed.");if(g.installed.filter(y=>d(y)&&y.enabled===!0&&typeof y.pluginId=="string"&&y.pluginId==="wombat@wombat-local").length>1)throw new Error("Multiple Wombat plugins are enabled. Choose one in Codex, then rerun the installer.");let v="wombat";f="requirements";let L=C.default.join(n,"plugin","wombat-runtime.json"),N=(0,E.lstatSync)(L);if(!N.isFile()||N.isSymbolicLink()||N.size>65536)throw new Error("Invalid bundled runtime requirements.");let S=JSON.parse((0,E.readFileSync)(L,"utf8"));if(!d(S)||S.format!==1||typeof S.version!="string"||!/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(S.version)||typeof S.skillContentHash!="string"||!/^[a-f0-9]{64}$/.test(S.skillContentHash))throw new Error("Invalid bundled runtime requirements.");a={plugin:v,expected:{pluginVersion:S.version,skillContentHash:S.skillContentHash}};let A=JSON.parse(await h("catalogs",["plugin","marketplace","list","--json"]));if(!d(A)||!Array.isArray(A.marketplaces))throw new Error("Unrecognized Codex marketplace list. Wombat is installed.");let k=A.marketplaces.find(y=>d(y)&&y.name==="wombat-local"),u;if(k!==void 0){if(!d(k)||!d(k.marketplaceSource)||k.marketplaceSource.sourceType!=="local"||typeof k.marketplaceSource.source!="string")throw new Error("Existing wombat-local marketplace is not local. Choose its source in Codex before retrying.");C.default.resolve(k.marketplaceSource.source)!==n&&(u=k.marketplaceSource.source,await h("unregister",["plugin","marketplace","remove","wombat-local"]))}let P=!1;try{await h("marketplace",["plugin","marketplace","add",n]),P=!0;let y=JSON.parse(await h("install",["plugin","add",v+"@wombat-local","--json"]));if(!d(y)||y.pluginId!==v+"@wombat-local"||typeof y.installedPath!="string"||!C.default.isAbsolute(y.installedPath))throw new Error("Unrecognized Codex plugin installation result. Check the plugin in Codex.")}catch(y){let z=f;if(u&&!c.aborted)try{P&&await h("restore-remove",["plugin","marketplace","remove","wombat-local"]),await h("restore",["plugin","marketplace","add",u])}catch{throw new Error("Plugin installation and marketplace recovery failed. Wombat is installed; restore wombat-local in Codex and rerun the installer.")}throw f=z,y}let I,j=await h("verify",["system","doctor","--project",process.cwd(),"--json"],[process.execPath,C.default.resolve(n,"../wombat.js")],[0,1,2]);try{I=JSON.parse(j)}catch{throw new _("SETUP_INVALID_RESPONSE","The verification response is not valid JSON.","Run wombat system doctor --json to check the installed runtime. Do not reinstall the runtime.")}a={...a,...tt(I)};let F=Jt(I,v,S);if(F)throw F;if(b===1)throw new _("VERIFY_COMMAND_FAILED","Verification exited with status 1; the returned checks do not explain the failure.","Run wombat system doctor --project "+oe(process.cwd())+" --json to inspect this state. Do not reinstall the runtime.");i=!0;let H=d(I)&&d(I.discovery)?I.discovery:{};return{name:v,discoveryVerified:H.status==="available",warningPaths:Array.isArray(H.parseErrorPaths)?H.parseErrorPaths.filter(y=>typeof y=="string"&&y.length<=4096&&!/[\x00-\x1f\x7f]/.test(y)).slice(0,32):[]}}catch(h){for(let u of(0,E.readdirSync)(l))(0,E.rmSync)(C.default.join(l,u),{force:!0});let g=h instanceof _?h:new _("PLUGIN_INSTALL_FAILED",h instanceof SyntaxError?"Codex returned invalid JSON.":h instanceof Error?h.message:"Plugin installation failed.","Check this stage before retrying only the plugin installation with --plugin-only (PowerShell: -PluginOnly)."),R=C.default.join(l,"diagnostic.json"),v={outputVersion:1,stage:f,code:g.code,project:process.cwd(),checkedAt:new Date().toISOString(),...a},L=!1;try{(0,E.writeFileSync)(R,JSON.stringify(v,null,2)+`
`,{mode:384}),L=!0}catch{}let N=a.runtimeChecks,S=g.code!=="INSTALLATION_CHECK_FAILED"&&Array.isArray(N)&&N.some(u=>d(u)&&u.status==="compatible")?" Wombat bundle compatibility passed.":"",A=d(a.discovery)?a.discovery:{},k=A.errorCode==="SKILL_PARSE_ERROR"&&Array.isArray(A.parseErrorPaths)&&A.parseErrorPaths.length?" Skill parsing paths: "+A.parseErrorPaths.join(", ")+".":"";throw new Error(`Wombat is installed. Plugin ${f} failed [${g.code}]: ${g.message}${S}${k} ${g.recovery} Installed files and data are retained.${L?" Diagnostic summary: "+R:" Diagnostic summary could not be saved."}`)}finally{process.off("SIGINT",w),process.off("SIGTERM",w),i&&(0,E.rmSync)(l,{recursive:!0,force:!0})}}if(process.argv[1]==="-"||C.default.basename(process.argv[1]??"")==="install-plugin-bootstrap.ts"){let e=process.argv[2];!e||process.argv.length!==3?(console.error("A bundled plugin marketplace path is required."),process.exitCode=2):nt(e).then(t=>{t.discoveryVerified?console.log(`Installed and verified ${t.name} through Codex for ${process.cwd()}. Start a new Codex project conversation and ask $${t.name}:wombat to improve the Harness for a selected task.`):console.log(`Wombat runtime and plugin files are installed; the discovered Wombat bundle passed compatibility checks. Codex project discovery remains incomplete [SKILL_PARSE_ERROR].${t.warningPaths.length?" Check: "+t.warningPaths.join(", "):" Check Skill parsing errors in Codex."} Fix the reported Skill errors, then run wombat system doctor --json. Do not reinstall Wombat.`)},t=>{console.error(t instanceof Error?t.message:"Plugin installation failed. Wombat is installed."),process.exitCode=1})}0&&(module.exports={installBundledPlugin});
// END generated Wombat plugin bootstrap
WOMBAT_PLUGIN_BOOTSTRAP
}
install_plugin
