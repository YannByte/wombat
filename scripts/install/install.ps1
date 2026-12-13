param(
  [string]$Version = "latest",
  [string]$Prefix = "$HOME\.local",
  [string]$BaseUrl = "",
  [switch]$NoModifyPath,
  [switch]$Plugin,
  [switch]$PluginOnly
)
$ErrorActionPreference = "Stop"

$installRoot = Join-Path $Prefix "lib\wombat"
$binDir = Join-Path $Prefix "bin"
$launcher = Join-Path $binDir "wombat.cmd"
if ($PluginOnly) {
  if ($Version -ne "latest" -or $BaseUrl) { throw "-PluginOnly uses the current installed version; omit -Version and -BaseUrl" }
  $pointer = Join-Path $installRoot "current.txt"
  if (-not (Test-Path (Join-Path $installRoot ".managed-by-wombat") -PathType Leaf) -or -not (Test-Path $pointer -PathType Leaf) -or (Get-Item $installRoot).LinkType -or (Get-Item $pointer).LinkType -or (Get-Item $pointer).Length -gt 128) { throw "A managed Wombat installation is required for -PluginOnly" }
  $releaseId = (Get-Content $pointer -Raw).TrimEnd("`r", "`n")
  if ($releaseId -notmatch '^[0-9A-Za-z][0-9A-Za-z._-]{0,127}$') { throw "Invalid Wombat installation pointer" }
  $destination = Join-Path $installRoot "versions\$releaseId"
  if ((Get-Item $destination).LinkType -or -not (Test-Path (Join-Path $destination "runtime\node.exe") -PathType Leaf) -or -not (Test-Path (Join-Path $destination "lib\wombat.js") -PathType Leaf)) { throw "The current Wombat runtime is incomplete; reinstall it before retrying the plugin" }
  $release = Get-Content (Join-Path $destination "release.json") -Raw | ConvertFrom-Json
  if ($release.format -ne 1 -or $release.version -notmatch '^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$' -or $release.source -notmatch '^[0-9a-f]{40}$' -or $release.sourceSha256 -notmatch '^[0-9a-f]{64}$' -or "$($release.version)-$($release.source.Substring(0,12))-$($release.sourceSha256.Substring(0,12))" -ne $releaseId) { throw "Invalid Wombat release identity" }
  $Plugin = $true
  Write-Host "Reusing the current Wombat runtime for plugin installation."
} else {
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne [Runtime.InteropServices.Architecture]::X64) { throw "This release supports Windows x64" }
$tar = Join-Path $env:SystemRoot "System32\tar.exe"
if (-not (Test-Path -LiteralPath $tar -PathType Leaf)) { throw "Windows tar.exe is required" }
$repo = "YannByte/wombat"
$target = "win32-x64"
$archive = "wombat-$target.tar.gz"
if ($Version -eq "latest") { $base = "https://github.com/$repo/releases/latest/download" }
else {
  $tag = if ($Version.StartsWith("v")) { $Version } else { "v$Version" }
  $base = "https://github.com/$repo/releases/download/$tag"
}
if ($BaseUrl) { $base = $BaseUrl.TrimEnd('/') }

$temp = Join-Path ([IO.Path]::GetTempPath()) ("wombat-install-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
  $archivePath = Join-Path $temp $archive
  $checksums = Join-Path $temp "SHA256SUMS"
  Invoke-WebRequest "$base/$archive" -OutFile $archivePath
  Invoke-WebRequest "$base/SHA256SUMS" -OutFile $checksums
  $line = Get-Content $checksums | Where-Object { $_ -match "^[0-9a-f]{64}\s+$([regex]::Escape($archive))$" } | Select-Object -First 1
  if (-not $line) { throw "Checksum not found for $archive" }
  $expected = ($line -split '\s+')[0]
  $actual = (Get-FileHash -Algorithm SHA256 $archivePath).Hash.ToLowerInvariant()
  if ($actual -ne $expected.ToLowerInvariant()) { throw "Checksum mismatch for $archive" }
  $names = & $tar -tzf $archivePath
  if ($LASTEXITCODE -ne 0 -or -not $names -or ($names | Where-Object { $_ -notmatch '^wombat/?' -or $_ -match '(^|/)\.\.(/|$)' -or $_.StartsWith('/') })) { throw "Unsafe path in $archive" }
  $listing = & $tar -tvzf $archivePath
  if ($LASTEXITCODE -ne 0 -or ($listing | Where-Object { $_ -and $_[0] -notin @('-', 'd') })) { throw "Links or special files are not allowed in $archive" }
  & $tar -xzf $archivePath -C $temp
  if ($LASTEXITCODE -ne 0) { throw "Could not extract $archive" }

  $payload = Join-Path $temp "wombat"
  $runtime = Join-Path $payload "runtime\node.exe"
  $releaseFile = Join-Path $payload "release.json"
  if (-not (Test-Path $runtime) -or -not (Test-Path (Join-Path $payload "lib\wombat.js")) -or -not (Test-Path $releaseFile)) { throw "Invalid Wombat archive" }
  $release = Get-Content $releaseFile -Raw | ConvertFrom-Json
  if ($release.format -ne 1 -or $release.target -ne $target -or $release.version -notmatch '^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$' -or $release.source -notmatch '^[0-9a-f]{40}$' -or $release.sourceSha256 -notmatch '^[0-9a-f]{64}$') { throw "Invalid Wombat release identity" }
  $releaseId = "$($release.version)-$($release.source.Substring(0,12))-$($release.sourceSha256.Substring(0,12))"

  $installRoot = Join-Path $Prefix "lib\wombat"
  $versions = Join-Path $installRoot "versions"
  $binDir = Join-Path $Prefix "bin"
  $launcher = Join-Path $binDir "wombat.cmd"
  $marker = Join-Path $installRoot ".managed-by-wombat"
  New-Item -ItemType Directory -Force -Path (Join-Path $Prefix "lib"), $binDir | Out-Null
  if ((Test-Path $installRoot) -and -not (Test-Path $marker)) { throw "Refusing to replace an unmanaged directory: $installRoot" }
  if ((Test-Path $launcher) -and -not ((Get-Content $launcher -Raw) -match 'managed GitHub installation')) { throw "Refusing to replace an unmanaged command: $launcher" }
  New-Item -ItemType Directory -Force -Path $versions | Out-Null
  $destination = Join-Path $versions $releaseId
  if (-not (Test-Path $destination)) { Move-Item $payload $destination }
  Set-Content -Path $marker -Value "managed GitHub installation"
  $nextPointer = Join-Path $installRoot ".current-$PID"
  Set-Content -Path $nextPointer -Value $releaseId
  Move-Item -Force $nextPointer (Join-Path $installRoot "current.txt")
  $launcherText = @'
@echo off
rem Wombat managed GitHub installation
set "WOMBAT_INSTALL_ROOT=%~dp0..\lib\wombat"
set "WOMBAT_ENDPOINT_FILE=%~dp0..\lib\wombat\endpoint.json"
set /p WOMBAT_RELEASE=<"%~dp0..\lib\wombat\current.txt"
"%~dp0..\lib\wombat\versions\%WOMBAT_RELEASE%\runtime\node.exe" "%~dp0..\lib\wombat\versions\%WOMBAT_RELEASE%\lib\wombat.js" %*
'@
  Set-Content -Path $launcher -Value $launcherText
  $installedVersion = (& $launcher --version --json | ConvertFrom-Json).version
  Write-Host "Installed Wombat $installedVersion for $target"
  if (-not $NoModifyPath) {
    $normalizedBin = [IO.Path]::GetFullPath($binDir).TrimEnd('\')
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $hasUserPath = ($userPath -split ';' | Where-Object { $_ } | Where-Object {
      try { [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($_)).TrimEnd('\') -eq $normalizedBin } catch { $false }
    }).Count -gt 0
    if (-not $hasUserPath) {
      $nextUserPath = if ($userPath) { "$userPath;$binDir" } else { $binDir }
      [Environment]::SetEnvironmentVariable("Path", $nextUserPath, "User")
    }
    $hasProcessPath = ($env:PATH -split ';' | Where-Object { $_ } | Where-Object {
      try { [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($_)).TrimEnd('\') -eq $normalizedBin } catch { $false }
    }).Count -gt 0
    if (-not $hasProcessPath) { $env:PATH = "$binDir;$env:PATH" }
    $resolvedLauncher = Get-Command wombat.cmd -ErrorAction SilentlyContinue
    if (-not $resolvedLauncher -or [IO.Path]::GetFullPath($resolvedLauncher.Source) -ne [IO.Path]::GetFullPath($launcher)) { throw "Could not activate Wombat on PATH" }
    Write-Host "Added $binDir to the user PATH."
  }
}
finally {
  if (Test-Path $temp) { Remove-Item -Recurse -Force $temp }
}
}
if ($Plugin) {
  $pluginBootstrap = @'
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
"use strict";var ct=Object.create;var F=Object.defineProperty;var ut=Object.getOwnPropertyDescriptor;var dt=Object.getOwnPropertyNames;var pt=Object.getPrototypeOf,mt=Object.prototype.hasOwnProperty;var x=(e,t)=>()=>(t||e((t={exports:{}}).exports,t),t.exports),ft=(e,t)=>{for(var n in t)F(e,n,{get:t[n],enumerable:!0})},ae=(e,t,n,o)=>{if(t&&typeof t=="object"||typeof t=="function")for(let r of dt(t))!mt.call(e,r)&&r!==n&&F(e,r,{get:()=>t[r],enumerable:!(o=ut(t,r))||o.enumerable});return e};var K=(e,t,n)=>(n=e!=null?ct(pt(e)):{},ae(t||!e||!e.__esModule?F(n,"default",{value:e,enumerable:!0}):n,e)),gt=e=>ae(F({},"__esModule",{value:!0}),e);var pe=x((nn,de)=>{de.exports=ue;ue.sync=yt;var le=require("fs");function ht(e,t){var n=t.pathExt!==void 0?t.pathExt:process.env.PATHEXT;if(!n||(n=n.split(";"),n.indexOf("")!==-1))return!0;for(var o=0;o<n.length;o++){var r=n[o].toLowerCase();if(r&&e.substr(-r.length).toLowerCase()===r)return!0}return!1}function ce(e,t,n){return!e.isSymbolicLink()&&!e.isFile()?!1:ht(t,n)}function ue(e,t,n){le.stat(e,function(o,r){n(o,o?!1:ce(r,e,t))})}function yt(e,t){return ce(le.statSync(e),e,t)}});var ye=x((rn,he)=>{he.exports=fe;fe.sync=wt;var me=require("fs");function fe(e,t,n){me.stat(e,function(o,r){n(o,o?!1:ge(r,t))})}function wt(e,t){return ge(me.statSync(e),t)}function ge(e,t){return e.isFile()&&Et(e,t)}function Et(e,t){var n=e.mode,o=e.uid,r=e.gid,s=t.uid!==void 0?t.uid:process.getuid&&process.getuid(),l=t.gid!==void 0?t.gid:process.getgid&&process.getgid(),p=parseInt("100",8),w=parseInt("010",8),c=parseInt("001",8),m=p|w,i=n&c||n&w&&r===l||n&p&&o===s||n&m&&s===0;return i}});var Ee=x((sn,we)=>{var on=require("fs"),B;process.platform==="win32"||global.TESTING_WINDOWS?B=pe():B=ye();we.exports=X;X.sync=bt;function X(e,t,n){if(typeof t=="function"&&(n=t,t={}),!n){if(typeof Promise!="function")throw new TypeError("callback not provided");return new Promise(function(o,r){X(e,t||{},function(s,l){s?r(s):o(l)})})}B(e,t||{},function(o,r){o&&(o.code==="EACCES"||t&&t.ignoreErrors)&&(o=null,r=!1),n(o,r)})}function bt(e,t){try{return B.sync(e,t||{})}catch(n){if(t&&t.ignoreErrors||n.code==="EACCES")return!1;throw n}}});var Ae=x((an,ke)=>{var D=process.platform==="win32"||process.env.OSTYPE==="cygwin"||process.env.OSTYPE==="msys",be=require("path"),St=D?";":":",Se=Ee(),xe=e=>Object.assign(new Error(`not found: ${e}`),{code:"ENOENT"}),Ce=(e,t)=>{let n=t.colon||St,o=e.match(/\//)||D&&e.match(/\\/)?[""]:[...D?[process.cwd()]:[],...(t.path||process.env.PATH||"").split(n)],r=D?t.pathExt||process.env.PATHEXT||".EXE;.CMD;.BAT;.COM":"",s=D?r.split(n):[""];return D&&e.indexOf(".")!==-1&&s[0]!==""&&s.unshift(""),{pathEnv:o,pathExt:s,pathExtExe:r}},ve=(e,t,n)=>{typeof t=="function"&&(n=t,t={}),t||(t={});let{pathEnv:o,pathExt:r,pathExtExe:s}=Ce(e,t),l=[],p=c=>new Promise((m,i)=>{if(c===o.length)return t.all&&l.length?m(l):i(xe(e));let a=o[c],b=/^".*"$/.test(a)?a.slice(1,-1):a,g=be.join(b,e),h=!b&&/^\.[\\\/]/.test(e)?e.slice(0,2)+g:g;m(w(h,c,0))}),w=(c,m,i)=>new Promise((a,b)=>{if(i===r.length)return a(p(m+1));let g=r[i];Se(c+g,{pathExt:s},(h,R)=>{if(!h&&R)if(t.all)l.push(c+g);else return a(c+g);return a(w(c,m,i+1))})});return n?p(0).then(c=>n(null,c),n):p(0)},xt=(e,t)=>{t=t||{};let{pathEnv:n,pathExt:o,pathExtExe:r}=Ce(e,t),s=[];for(let l=0;l<n.length;l++){let p=n[l],w=/^".*"$/.test(p)?p.slice(1,-1):p,c=be.join(w,e),m=!w&&/^\.[\\\/]/.test(e)?e.slice(0,2)+c:c;for(let i=0;i<o.length;i++){let a=m+o[i];try{if(Se.sync(a,{pathExt:r}))if(t.all)s.push(a);else return a}catch{}}}if(t.all&&s.length)return s;if(t.nothrow)return null;throw xe(e)};ke.exports=ve;ve.sync=xt});var Pe=x((ln,Z)=>{"use strict";var Ie=(e={})=>{let t=e.env||process.env;return(e.platform||process.platform)!=="win32"?"PATH":Object.keys(t).reverse().find(o=>o.toUpperCase()==="PATH")||"Path"};Z.exports=Ie;Z.exports.default=Ie});var Te=x((cn,Ne)=>{"use strict";var Le=require("path"),Ct=Ae(),vt=Pe();function kt(e){let t=Object.keys(e).find(n=>n.toUpperCase()==="PATHEXT");return t?e[t]:void 0}function Oe(e,t){let n=e.options.env||process.env,o=process.cwd(),r=e.options.cwd!=null,s=r&&process.chdir!==void 0&&!process.chdir.disabled;if(s)try{process.chdir(e.options.cwd)}catch{}let l;try{l=Ct.sync(e.command,{path:n[vt({env:n})],pathExt:t?Le.delimiter:kt(n)})}catch{}finally{s&&process.chdir(o)}return l&&(l=Le.resolve(r?e.options.cwd:"",l)),l}function At(e){return Oe(e)||Oe(e,!0)}Ne.exports=At});var Re=x((un,U)=>{"use strict";var It=/([()\][!^"`<>&|;, *?])/g,Pt=/[\r\n]/;function G(e){if(Pt.test(e))throw new TypeError("The command and its arguments cannot contain line breaks when executed through cmd.exe")}function V(e){return e.replace(/%/g,"%%cd:~,%")}function _e(e,t){let n='"',o=0;for(let r of e){if(r==="\\"){o+=1;continue}r==='"'?n+="\\".repeat(o*2)+t:n+="\\".repeat(o)+r,o=0}return`${n}${"\\".repeat(o*2)}"`}function Lt(e){return G(e),`"${V(e)}"`}function Ot(e){return e=`${e}`,G(e),e=_e(e,'\\"'),e=V(e.replace(It,"^$1")),e}function Nt(e){return G(e),`"${V(e)}"`}function Tt(e){return e=`${e}`,G(e),V(_e(e,'""'))}U.exports.command=Lt;U.exports.argument=Ot;U.exports.batchCommand=Nt;U.exports.batchArgument=Tt});var De=x((dn,je)=>{"use strict";je.exports=/^#!(.*)/});var Ue=x((pn,$e)=>{"use strict";var _t=De();$e.exports=(e="")=>{let t=e.match(_t);if(!t)return null;let[n,o]=t[0].replace(/#! ?/,"").split(" "),r=n.split("/").pop();return r==="env"?o:o?`${r} ${o}`:r}});var Fe=x((mn,Me)=>{"use strict";var Y=require("fs"),Rt=Ue();function jt(e){let n=Buffer.alloc(150),o;try{o=Y.openSync(e,"r"),Y.readSync(o,n,0,150,0)}catch{}finally{if(o!==void 0)try{Y.closeSync(o)}catch{}}return Rt(n.toString())}Me.exports=jt});var We=x((fn,Ve)=>{"use strict";var Dt=require("path"),Q=Te(),W=Re(),$t=Fe(),Ut=process.platform==="win32",Mt=/\.(?:com|exe)$/i,Be=/\.(?:bat|cmd)$/i,Ge=/[.\s]+$/;function Ft(e){e.file=Q(e);let t=e.file&&$t(e.file);return t?(e.args.unshift(e.file),e.command=t,Q(e)):e.file}function Bt(e,t){if(t)return Be.test(t.replace(Ge,""));let n=e.command.replace(Ge,""),o=n!==e.command?Q(Object.assign({},e,{command:n})):null;return Be.test(o||n)}function Gt(e){if(!Ut)return e;e.command=e.command.replace(/"/g,"");let t=Ft(e),n=!Mt.test(t);if(e.options.forceShell||n){e.command=Dt.normalize(e.command),Bt(e,t)?(e.command=W.batchCommand(e.command),e.args=e.args.map(r=>W.batchArgument(r))):(e.command=W.command(e.command),e.args=e.args.map(r=>W.argument(r)));let o=[e.command].concat(e.args).join(" ");e.args=["/d","/e:on","/v:off","/s","/c",`"${o}"`],e.command=process.env.comspec||"cmd.exe",e.options.windowsVerbatimArguments=!0}return e}function Vt(e,t,n){t&&!Array.isArray(t)&&(n=t,t=null),t=t?t.slice(0):[],n=Object.assign({},n);let o={command:e,args:t,options:n,file:void 0,original:{command:e,args:t}};return n.shell?o:Gt(o)}Ve.exports=Vt});var ze=x((gn,He)=>{"use strict";var ee=process.platform==="win32";function te(e,t){return Object.assign(new Error(`${t} ${e.command} ENOENT`),{code:"ENOENT",errno:"ENOENT",syscall:`${t} ${e.command}`,path:e.command,spawnargs:e.args})}function Wt(e,t){if(!ee)return;let n=e.emit;e.emit=function(o,r){if(o==="exit"){let s=qe(r,t);if(s)return n.call(e,"error",s)}return n.apply(e,arguments)}}function qe(e,t){return ee&&e===1&&!t.file?te(t.original,"spawn"):null}function qt(e,t){return ee&&e===1&&!t.file?te(t.original,"spawnSync"):null}He.exports={hookChildProcess:Wt,verifyENOENT:qe,verifyENOENTSync:qt,notFoundError:te}});var Xe=x((hn,$)=>{"use strict";var Ke=require("child_process"),ne=We(),re=ze();function Je(e,t,n){let o=ne(e,t,n),r=Ke.spawn(o.command,o.args,o.options);return re.hookChildProcess(r,o),r}function Ht(e,t,n){let o=ne(e,t,n),r=Ke.spawnSync(o.command,o.args,o.options);return r.error=r.error||re.verifyENOENTSync(r.status,o),r}$.exports=Je;$.exports.spawn=Je;$.exports.sync=Ht;$.exports._parse=ne;$.exports._enoent=re});var Yt={};ft(Yt,{installBundledPlugin:()=>rt});module.exports=gt(Yt);var E=require("node:fs"),C=K(require("node:path"),1),tt=K(require("node:os"),1);var J=["protocol","runtime","plugins/workspace","plugins/inspection","plugins/evaluation","plugins/improvement","plugins/agents","plugins/storage","plugins/inspectors","plugins/executors","plugins/evaluators","plugins/strategies","plugins/proposers","plugins/reflectors","plugins/renderers","apps/cli"],en=J.map(e=>e+"/package.json");var Ze=require("node:child_process"),Ye=K(Xe(),1),q=require("node:fs"),T=require("node:fs");var oe=require("node:timers/promises");function Qe(e){let t=/\n\[(stdout|stderr)\] /g,n=[...e.matchAll(t)];return n.map((o,r)=>o[1]==="stdout"?e.slice(o.index+o[0].length,n[r+1]?.index??e.length):"").join("")}async function Jt(e){if(!e.pid)return e.exitCode!==null||e.signalCode!==null;let n=(e.exitCode!==null||e.signalCode!==null)&&[e.stdin,e.stdout,e.stderr].every(o=>!o||o.closed)?Promise.resolve():new Promise(o=>e.once("close",()=>o()));if(process.platform==="win32"){let o=(0,Ze.spawnSync)("taskkill",["/PID",String(e.pid),"/T","/F"],{encoding:"utf8",timeout:5e3,maxBuffer:65536,windowsHide:!0});(o.error||o.status!==0)&&e.kill("SIGKILL")}else{try{process.kill(-e.pid,"SIGTERM")}catch{e.kill("SIGTERM")}await Promise.race([n,(0,oe.setTimeout)(1e3)]);try{process.kill(-e.pid,"SIGKILL")}catch{e.exitCode===null&&e.signalCode===null&&e.kill("SIGKILL")}}return await Promise.race([n.then(()=>!0),(0,oe.setTimeout)(3e3).then(()=>!1)])}async function et(e){let[t,...n]=e.command;if(!t)throw new Error("Command cannot be empty");let o=(0,T.openSync)(e.logFile,"wx",384);(0,T.writeSync)(o,`start=${new Date().toISOString()}
timeoutMs=${e.timeoutMs}
command=${JSON.stringify(e.command)}
`),(0,T.closeSync)(o);let r=(0,T.createWriteStream)(e.logFile,{flags:"a"}),s=(0,q.statSync)(e.logFile).size,l=!1,p=!1,w=!1,c=!1,m,i,a,b,g=new Promise(u=>{b=u}),h=(0,Ye.default)(t,n,{cwd:e.cwd,env:e.env,detached:process.platform!=="win32",stdio:["ignore","pipe","pipe"],windowsHide:!0}),R=new Promise(u=>h.once("close",P=>u({exitCode:P}))),v=u=>{u==="timeout"&&(l=!0),u==="output"&&(p=!0),u==="signal"&&(w=!0),a??=Jt(h),a.then(b)},L=()=>v("signal");e.signal?.addEventListener("abort",L,{once:!0}),e.signal?.aborted&&L();let N=setTimeout(()=>v("timeout"),e.timeoutMs),S=(u,P)=>{if(p||i)return;let I=Buffer.from(`
[${u}] `),j=e.maxBytes-s;if(j<=I.length||P.byteLength>j-I.length){let M=Buffer.from(`
[output budget exceeded; process terminated]
`);j>0&&r.write(M.subarray(0,j)),s=e.maxBytes,v("output");return}s+=I.length+P.byteLength,r.write(I),r.write(P)};h.stdout?.on("data",u=>S("stdout",u)),h.stderr?.on("data",u=>S("stderr",u)),h.once("error",u=>{m=u}),r.once("error",u=>{i=u,v("output")});let A,k=!1;try{A=await Promise.race([R,g.then(P=>{k=!P})])}finally{clearTimeout(N),e.signal?.removeEventListener("abort",L),a&&(c=!await a),(k||c)&&(h.stdout?.destroy(),h.stderr?.destroy()),await new Promise(u=>{r.closed?u():(r.once("finish",()=>u()),r.once("close",()=>u()),r.end())})}return{exitCode:A?.exitCode??h.exitCode,timedOut:l,outputLimit:p,interrupted:w,closeTimedOut:c,...i?{logError:i.message}:{},...m?{spawnError:m}:{}}}var d=e=>!!e&&typeof e=="object"&&!Array.isArray(e),_=class extends Error{code;recovery;constructor(t,n,o){super(n),this.code=t,this.recovery=o}},O=e=>typeof e=="string"&&/^[A-Z][A-Z0-9_]{0,63}$/.test(e)?e:void 0,ie=e=>"'"+e.replaceAll("'",process.platform==="win32"?"''":"'\\''")+"'";function Xt(e,t,n){let o=`Run only the read-only check: wombat system doctor --project ${ie(process.cwd())} --json. Do not reinstall the runtime.`,r=(i,a,b=o)=>new _(i,a,b);if(d(e)&&d(e.error)&&O(e.error.code))return r(O(e.error.code),"The installed CLI reported a verification error ["+O(e.error.code)+"].");if(!d(e)||e.outputVersion!==1&&e.outputVersion!==2||!d(e.discovery)||!Array.isArray(e.discovery.instances)||!Array.isArray(e.runtimeChecks))return r("SETUP_INVALID_RESPONSE","The verification response is invalid.");let s=e.discovery;if(s.status!=="available"&&s.errorCode!=="SKILL_PARSE_ERROR"){let i=O(s.errorCode)??{missing:"PLUGIN_NOT_DISCOVERED",disabled:"PLUGIN_DISABLED",ambiguous:"PLUGIN_AMBIGUOUS"}[String(s.status)]??"PLUGIN_DISCOVERY_UNAVAILABLE",a={LOCAL_ACCESS_DENIED:"Local permissions prevented Codex plugin discovery. Run the check in a terminal allowed to access Codex.",CODEX_DISCONNECTED:"Codex disconnected during plugin discovery.",CODEX_TIMEOUT:"Codex plugin discovery timed out.",SETUP_TIMEOUT:"Plugin discovery exceeded the setup deadline.",CANCELLED:"Plugin discovery did not complete before cancellation or the setup deadline.",SKILL_PARSE_ERROR:"Codex reported Skill parsing errors in this project.",PLUGIN_NOT_DISCOVERED:"Codex did not discover the installed Wombat Skill in this project.",PLUGIN_DISABLED:"The Wombat Skill is disabled in this project.",PLUGIN_AMBIGUOUS:"More than one Wombat Skill is enabled in this project."},b=["PLUGIN_DISABLED","PLUGIN_AMBIGUOUS","PLUGIN_NOT_DISCOVERED","SKILL_PARSE_ERROR"].includes(i)?"Check this project's plugin settings and Skill errors in Codex first. ":"";return r(i,a[i]??"Codex plugin discovery is unavailable.",b+o)}let l=Array.isArray(s.instances)?s.instances.filter(i=>d(i)&&i.enabled===!0):[],p=l.length===1&&d(l[0])?l[0]:null;if(!p||p.name!==t+":wombat"||typeof p.path!="string"||!C.default.isAbsolute(p.path))return r("PLUGIN_SELECTION_MISMATCH","Codex selected a different or ambiguous Wombat Skill.","Select one intended Wombat plugin in Codex. "+o);if(s.errorCode==="SKILL_PARSE_ERROR"&&Array.isArray(s.parseErrorPaths)&&s.parseErrorPaths.includes(p.path))return r("SKILL_PARSE_ERROR","Codex could not parse the selected Wombat Skill.");let w=e.runtimeChecks.filter(i=>d(i)&&i.path===p.path);if(w.length!==1||!d(w[0])){let i=Array.isArray(e.errorCodes)&&e.errorCodes.some(a=>["SETUP_TIMEOUT","CANCELLED"].includes(String(a)));return r(i?"SETUP_TIMEOUT":"PLUGIN_RUNTIME_CHECK_MISSING",i?"The setup deadline expired before runtime compatibility could be verified.":"No unique runtime check was returned for the discovered Wombat Skill.")}let c=w[0];if(c.status!=="compatible"){let i=["modified","incompatible","unmanaged"].includes(String(c.status))?"Repair only the plugin with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.":o;return r(O(c.errorCode)??{modified:"SKILL_RESOURCE_CHANGED",incompatible:"SKILL_RUNTIME_MISMATCH",unmanaged:"PLUGIN_UNMANAGED"}[String(c.status)]??"PLUGIN_RUNTIME_UNAVAILABLE",`The discovered Wombat Skill runtime check is ${["modified","incompatible","unmanaged","unavailable"].includes(String(c.status))?c.status:"invalid"}.`,i)}if(c.pluginVersion!==n.version){let i=typeof c.pluginVersion=="string"&&/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(c.pluginVersion)?c.pluginVersion:"unknown";return r("PLUGIN_VERSION_MISMATCH",`Expected plugin ${n.version}; Codex discovered ${i}.`,"Refresh only the plugin with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.")}if(c.skillContentHash!==n.skillContentHash)return r("PLUGIN_CONTENT_MISMATCH","The discovered Skill content differs from the installed runtime bundle.","Repair only the plugin with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.");let m=nt(e).installationChecks;if(Array.isArray(m)){let i=m.filter(a=>d(a)&&a.status==="fail").map(a=>d(a)?a.id:"").filter(Boolean);if(i.length)return r("INSTALLATION_CHECK_FAILED","The discovered Wombat bundle is compatible; local installation checks failed: "+i.join(", ")+".")}}function nt(e){if(!d(e))return{};let t=new Set(["available","unavailable","missing","disabled","ambiguous","compatible","modified","incompatible","unmanaged"]),n=r=>typeof r=="string"&&r.length<=4096&&!/[\x00-\x1f\x7f]/.test(r)?r:null,o=d(e.discovery)?e.discovery:{};return{discovery:{status:t.has(String(o.status))?o.status:null,errorCode:O(o.errorCode)??null,instances:Array.isArray(o.instances)?o.instances.slice(0,32).filter(d).map(r=>({name:n(r.name),path:n(r.path),enabled:r.enabled===!0})):[],parseErrorPaths:Array.isArray(o.parseErrorPaths)?o.parseErrorPaths.slice(0,32).map(n).filter(Boolean):[]},runtimeVersion:n(e.runtimeVersion),installationChecks:Array.isArray(e.installationChecks)?e.installationChecks.slice(0,16).filter(d).filter(r=>["installation","path","runtime","codex-source"].includes(String(r.id))&&["pass","warning","fail"].includes(String(r.status))).map(r=>({id:r.id,status:r.status})):[],runtimeChecks:Array.isArray(e.runtimeChecks)?e.runtimeChecks.slice(0,32).filter(d).map(r=>({path:n(r.path),status:t.has(String(r.status))?r.status:null,pluginVersion:n(r.pluginVersion),skillContentHash:typeof r.skillContentHash=="string"&&/^[a-f0-9]{64}$/.test(r.skillContentHash)?r.skillContentHash:null,missingCapabilities:Array.isArray(r.missingCapabilities)?r.missingCapabilities.slice(0,32).map(n).filter(Boolean):[],errorCode:O(r.errorCode)??null})):[],errorCodes:Array.isArray(e.errorCodes)?e.errorCodes.slice(0,32).map(O).filter(Boolean):[]}}function Zt(e){let t=C.default.join(e,".agents/plugins/marketplace.json"),n=(0,E.lstatSync)(t);if(!n.isFile()||n.isSymbolicLink()||n.size>65536)throw new Error("Invalid bundled plugin marketplace.");let o=JSON.parse((0,E.readFileSync)(t,"utf8"));if(!d(o)||o.name!=="wombat-local"||!Array.isArray(o.plugins))throw new Error("Invalid bundled plugin marketplace.");let r=o.plugins;if(r.length!==1||!["wombat"].every(s=>r.some(l=>d(l)&&l.name===s&&d(l.source)&&l.source.source==="local"&&l.source.path==="./plugin")))throw new Error("Invalid bundled plugin marketplace.")}async function rt(e,t={}){let n=C.default.resolve(e);Zt(n);let o=t.env??process.env,r=t.binary??o.WOMBAT_CODEX_BIN??"codex",s=/\.[cm]?js$/.test(r)?[process.execPath,r]:[r],l=(0,E.mkdtempSync)(C.default.join(tt.default.tmpdir(),"wombat-plugin-install-")),p=new AbortController,w=()=>p.abort(),c=t.signal?AbortSignal.any([t.signal,p.signal]):p.signal,m="list",i=!1,a={},b=null;process.once("SIGINT",w),process.once("SIGTERM",w);try{let g=async(y,z,ot=s,it=[0])=>{m=y;let se=C.default.join(l,m+".log"),f=await et({command:[...ot,...z],cwd:process.cwd(),env:{...o,WOMBAT_CODEX_BIN:r},logFile:se,timeoutMs:t.timeoutMs??2e4,maxBytes:1024*1024,signal:c});if(y==="verify"&&(b=f.exitCode,a={...a,verificationExitCode:f.exitCode}),f.exitCode===null||!it.includes(f.exitCode)||f.timedOut||f.outputLimit||f.interrupted||f.closeTimedOut||f.spawnError||f.logError){let st=f.spawnError?"executable unavailable":f.timedOut?"timeout":f.outputLimit?"output limit":f.interrupted?"cancelled":f.closeTimedOut?"cleanup incomplete":f.logError?"log write failed":"exit "+f.exitCode,at=f.spawnError?("code"in f.spawnError?O(f.spawnError.code):void 0)??"EXECUTABLE_UNAVAILABLE":f.timedOut?"TIMEOUT":f.outputLimit?"OUTPUT_LIMIT":f.interrupted?"CANCELLED":f.closeTimedOut?"CLEANUP_INCOMPLETE":f.logError?"LOG_WRITE_FAILED":"COMMAND_FAILED",lt=m==="verify"?`Run only the read-only check: wombat system doctor --project ${ie(process.cwd())} --json. Do not reinstall the runtime.`:"Retry only the plugin stage with --plugin-only (PowerShell: -PluginOnly); keep any custom prefix. Do not reinstall the runtime.";throw new _(at,`Codex plugin ${m} failed (${st}).`,lt)}return Qe((0,E.readFileSync)(se,"utf8"))},h=JSON.parse(await g("list",["plugin","list","--marketplace","wombat-local","--json"]));if(!d(h)||!Array.isArray(h.installed))throw new Error("Unrecognized Codex plugin list. Wombat is installed.");if(h.installed.filter(y=>d(y)&&y.enabled===!0&&typeof y.pluginId=="string"&&y.pluginId==="wombat@wombat-local").length>1)throw new Error("Multiple Wombat plugins are enabled. Choose one in Codex, then rerun the installer.");let v="wombat";m="requirements";let L=C.default.join(n,"plugin","wombat-runtime.json"),N=(0,E.lstatSync)(L);if(!N.isFile()||N.isSymbolicLink()||N.size>65536)throw new Error("Invalid bundled runtime requirements.");let S=JSON.parse((0,E.readFileSync)(L,"utf8"));if(!d(S)||S.format!==1||typeof S.version!="string"||!/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(S.version)||typeof S.skillContentHash!="string"||!/^[a-f0-9]{64}$/.test(S.skillContentHash))throw new Error("Invalid bundled runtime requirements.");a={plugin:v,expected:{pluginVersion:S.version,skillContentHash:S.skillContentHash}};let A=JSON.parse(await g("catalogs",["plugin","marketplace","list","--json"]));if(!d(A)||!Array.isArray(A.marketplaces))throw new Error("Unrecognized Codex marketplace list. Wombat is installed.");let k=A.marketplaces.find(y=>d(y)&&y.name==="wombat-local"),u;if(k!==void 0){if(!d(k)||!d(k.marketplaceSource)||k.marketplaceSource.sourceType!=="local"||typeof k.marketplaceSource.source!="string")throw new Error("Existing wombat-local marketplace is not local. Choose its source in Codex before retrying.");C.default.resolve(k.marketplaceSource.source)!==n&&(u=k.marketplaceSource.source,await g("unregister",["plugin","marketplace","remove","wombat-local"]))}let P=!1;try{await g("marketplace",["plugin","marketplace","add",n]),P=!0;let y=JSON.parse(await g("install",["plugin","add",v+"@wombat-local","--json"]));if(!d(y)||y.pluginId!==v+"@wombat-local"||typeof y.installedPath!="string"||!C.default.isAbsolute(y.installedPath))throw new Error("Unrecognized Codex plugin installation result. Check the plugin in Codex.")}catch(y){let z=m;if(u&&!c.aborted)try{P&&await g("restore-remove",["plugin","marketplace","remove","wombat-local"]),await g("restore",["plugin","marketplace","add",u])}catch{throw new Error("Plugin installation and marketplace recovery failed. Wombat is installed; restore wombat-local in Codex and rerun the installer.")}throw m=z,y}let I,j=await g("verify",["system","doctor","--project",process.cwd(),"--json"],[process.execPath,C.default.resolve(n,"../wombat.js")],[0,1,2]);try{I=JSON.parse(j)}catch{throw new _("SETUP_INVALID_RESPONSE","The verification response is not valid JSON.","Run wombat system doctor --json to check the installed runtime. Do not reinstall the runtime.")}a={...a,...nt(I)};let M=Xt(I,v,S);if(M)throw M;if(b===1)throw new _("VERIFY_COMMAND_FAILED","Verification exited with status 1; the returned checks do not explain the failure.","Run wombat system doctor --project "+ie(process.cwd())+" --json to inspect this state. Do not reinstall the runtime.");i=!0;let H=d(I)&&d(I.discovery)?I.discovery:{};return{name:v,discoveryVerified:H.status==="available",warningPaths:Array.isArray(H.parseErrorPaths)?H.parseErrorPaths.filter(y=>typeof y=="string"&&y.length<=4096&&!/[\x00-\x1f\x7f]/.test(y)).slice(0,32):[]}}catch(g){for(let u of(0,E.readdirSync)(l))(0,E.rmSync)(C.default.join(l,u),{force:!0});let h=g instanceof _?g:new _("PLUGIN_INSTALL_FAILED",g instanceof SyntaxError?"Codex returned invalid JSON.":g instanceof Error?g.message:"Plugin installation failed.","Check this stage before retrying only the plugin installation with --plugin-only (PowerShell: -PluginOnly)."),R=C.default.join(l,"diagnostic.json"),v={outputVersion:1,stage:m,code:h.code,project:process.cwd(),checkedAt:new Date().toISOString(),...a},L=!1;try{(0,E.writeFileSync)(R,JSON.stringify(v,null,2)+`
`,{mode:384}),L=!0}catch{}let N=a.runtimeChecks,S=h.code!=="INSTALLATION_CHECK_FAILED"&&Array.isArray(N)&&N.some(u=>d(u)&&u.status==="compatible")?" Wombat bundle compatibility passed.":"",A=d(a.discovery)?a.discovery:{},k=A.errorCode==="SKILL_PARSE_ERROR"&&Array.isArray(A.parseErrorPaths)&&A.parseErrorPaths.length?" Skill parsing paths: "+A.parseErrorPaths.join(", ")+".":"";throw new Error(`Wombat is installed. Plugin ${m} failed [${h.code}]: ${h.message}${S}${k} ${h.recovery} Installed files and data are retained.${L?" Diagnostic summary: "+R:" Diagnostic summary could not be saved."}`)}finally{process.off("SIGINT",w),process.off("SIGTERM",w),i&&(0,E.rmSync)(l,{recursive:!0,force:!0})}}if(process.argv[1]==="-"||C.default.basename(process.argv[1]??"")==="install-plugin-bootstrap.ts"){let e=process.argv[2];!e||process.argv.length!==3?(console.error("A bundled plugin marketplace path is required."),process.exitCode=2):rt(e).then(t=>{t.discoveryVerified?console.log(`Installed and verified ${t.name} through Codex for ${process.cwd()}. Start a new Codex project conversation and ask $${t.name}:wombat to improve the Harness for a selected task.`):console.log(`Wombat runtime and plugin files are installed; the discovered Wombat bundle passed compatibility checks. Codex project discovery remains incomplete [SKILL_PARSE_ERROR].${t.warningPaths.length?" Check: "+t.warningPaths.join(", "):" Check Skill parsing errors in Codex."} Fix the reported Skill errors, then run wombat system doctor --json. Do not reinstall Wombat.`)},t=>{console.error(t instanceof Error?t.message:"Plugin installation failed. Wombat is installed."),process.exitCode=1})}0&&(module.exports={installBundledPlugin});
// END generated Wombat plugin bootstrap
'@
  $pluginBootstrap | & (Join-Path $destination "runtime\node.exe") --input-type=commonjs - (Join-Path $destination "lib\skill")
  if ($LASTEXITCODE -ne 0) { throw "Codex plugin installation failed. Wombat remains installed; check Codex and rerun with -Plugin." }
}
