/**
 * Patches TETR.IO's /js/tetrio.js using structural regex matching so it works
 * across TETR.IO updates even when minified variable names change.
 */

function patchTetrioClient(source, { appearance = null, graphicsPreset = null, videoOverrides: extraVideo = null } = {}) {
  function replaceOne(pattern, replacer, label) {
    const matches = [...source.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'))];
    if (matches.length !== 1) {
      throw new Error(`TETR.IO patch mismatch for "${label}" (expected 1 match, found ${matches.length})`);
    }
    const m = matches[0];
    const replacement = typeof replacer === 'function' ? replacer(m) : replacer;
    source = source.slice(0, m.index) + replacement + source.slice(m.index + m[0].length);
  }

  // Discover dynamic minified identifiers
  const loginMatch = source.match(/(\w+)\.login\(e\.token,e\.userid,n,!1\)/);
  if (!loginMatch) throw new Error('TETR.IO patch mismatch: login identifier not found');
  const authVar = loginMatch[1];

  const pixiMatch = source.match(/(\w+)=new (\w+)\.Application\(\{width:256,height:256,view:(\w+)\("pixi"\),antialias:"low"!==(\w+)\.video\.graphics/);
  if (!pixiMatch) throw new Error('TETR.IO patch mismatch: main Pixi app not found');
  const [, appVar, pixiNsVar, domFnVar, settingsVar] = pixiMatch;

  const fgMatch = source.match(/(\w+)=new \w+\.Application\(\{width:256,height:256,view:\w+\("pixi-fg"\)/);
  const fgVar = fgMatch ? fgMatch[1] : 'null';

  const audioMatch = source.match(/\b(\w+)=\(\(\)=>\{const e=new AudioContext/);
  if (!audioMatch) throw new Error('TETR.IO patch mismatch: audio manager not found');
  const audioVar = audioMatch[1];

  const soloMatch = source.match(/window\.DEVHOOK_LOAD_REPLAY_RAW=e=>\{(\w+)\.loadReplay\(/);
  if (!soloMatch) throw new Error('TETR.IO patch mismatch: solo replay controller not found');
  const soloVar = soloMatch[1];

  const multiplexMatch = source.match(/(\w+)\.ENTERMIDGAME_LOCKED=!1/);
  const multiplexVar = multiplexMatch ? multiplexMatch[1] : null;

  const preloadMatch = source.match(/(\w+)\.finish\(\)\);const \w+=\w+\.shift\(\)/);
  if (!preloadMatch) throw new Error('TETR.IO patch mismatch: preload controller not found');
  const preloadVar = preloadMatch[1];

  const trMatch = source.match(/(\w+)\.Zenith=class extends \1/);
  const trVar = trMatch ? trMatch[1] : null;
  const profileMatch = source.match(/function (\w+)\(e\)\{const t=document\.createElement\("div"\);t\.classList\.add\("oob_modal"\),t\.classList\.add\("tetra_modal"\)/);
  const profileVar = profileMatch ? profileMatch[1] : null;

  // 1. Offline anonymous entry bypass
  replaceOne(
    new RegExp(`${domFnVar}\\("entry_button"\\)\\.addEventListener\\("click",\\(function\\(e\\)\\{let t=`),
    `${domFnVar}("entry_button").addEventListener("click",(window.__offlineEntryBound=true,function(e){if(window.__offlineMode){${authVar}.login("offline","000000000000000000000000","offline-replay",!1);document.body.classList.add("anon");${domFnVar}("entry_form").classList.add("hidden");${preloadVar}.finish();return}let t=`,
    'entry_button'
  );

  // 2. Expose WebAudio context on audio manager
  replaceOne(
    /const s=\{get id\(\)\{return n\.id\},get state\(\)/,
    'const s={get _ctx(){return n},get id(){return n.id},get state()',
    'audio_ctx_getter'
  );

  // 3. Capture Pixi namespace
  replaceOne(
    new RegExp(`${appVar}=new ${pixiNsVar}\\.Application\\(\\{width:256,height:256,view:${domFnVar}\\("pixi"\\)`),
    `window.__nativePixi=${pixiNsVar},${appVar}=new ${pixiNsVar}.Application({width:256,height:256,view:${domFnVar}("pixi")`,
    'pixi_app'
  );

  // 4. Expose internal engine objects on window.__native
  const gamesGetter = multiplexVar ? `(${multiplexVar}?.games||[])` : '[]';
  replaceOne(
    /window\.DEVHOOK_LOAD_REPLAY_RAW=e=>/,
    `window.__native={get games(){return ${gamesGetter}},get soloReplay(){return ${soloVar}},get app(){return ${appVar}},get foreground(){return ${fgVar}},get pixi(){return window.__nativePixi},get settings(){return ${settingsVar}},get audio(){return ${audioVar}},openProfile:${profileVar || 'null'}};window.DEVHOOK_LOAD_REPLAY_RAW=e=>`,
    'native_hook'
  );

  // 5. Fix countdown opening slide position in replay mode
  replaceOne(
    /case"slow":(\w+)\.animate\(this\.self\.hm\.H\.holder,\{0:\{"pivot\.y":(\w+)\((\w+)\.x\*this\.H\+1600\)\},1:\{"pivot\.y":\2\(\3\.x\*this\.Hh\)\}\},\.5,a\(\.06,\.18,\.42,1\.16\)\);break;/,
    (m) => {
      const [, animVar, scaleFn, constVar] = m;
      return `case "slow": {
        const holder = this.self.hm.H.holder;
        const startPivot = ${scaleFn}(${constVar}.x * this.H + 1600);
        if (this.options.display_replay) holder.pivot.y = startPivot;
        ${animVar}.animate(holder, {0: {"pivot.y": startPivot}, 1: {"pivot.y": ${scaleFn}(${constVar}.x * this.Hh)}}, .5, a(.06, .18, .42, 1.16));
        break;
      }`;
    },
    'slow_countdown_slide'
  );

  // 6. Capture SFX events for deterministic offline audio mixing (sounds named in window.__trdrMuteSfx, or played inside
  // window.__trdrMuteWindow [from, to] timeline seconds except the countdown, are skipped)
  replaceOne(
    new RegExp(`if\\(a<=0\\)return null;const r=e\\.createBufferSource\\(\\);r\\.buffer=b;`),
    `if(a<=0)return null;if(window.__trdrMuteSfx&&window.__trdrMuteSfx.has(t))return null;{const mw=window.__trdrMuteWindow;if(mw&&e.currentTime>=mw[0]&&e.currentTime<=mw[1]&&!/^(countdown|go$)/.test(t))return null}const __tpCustom=window.__tpResolveCustomSfx?window.__tpResolveCustomSfx(t):null;if(window.__offlineSfx){const __cb=__tpCustom?__tpCustom.buffer:b;const __co=__tpCustom?__tpCustom.offset:o.offset;const __cl=__tpCustom?__tpCustom.len:o.len;const q={buffer:__cb,offset:__co,length:__cl,gain:a,pan:"minimal"!==${settingsVar}.video.graphics?s:0,rate:"minimal"!==${settingsVar}.video.graphics?i:1,time:e.currentTime,stop:Infinity};window.__offlineSfx.push(q);const token={};C.set(token,{stop:(t=0)=>{q.stop=Math.min(q.stop,t||e.currentTime)}});return token}if(__tpCustom){const __res=window.__tpPlayResolvedSfx?window.__tpPlayResolvedSfx(e,__tpCustom,a,"minimal"!==${settingsVar}.video.graphics?s:0,"minimal"!==${settingsVar}.video.graphics?i:1):null;if(__res)return __res;}const r=e.createBufferSource();r.buffer=b;`,
    'sfx_hook'
  );

  // 7. Expose AudioContext & track BGM async jobs + decoded cache
  replaceOne(
    /BgmKill:h,BgmFadeOut:_/,
    '_context:e,BgmKill:h,BgmFadeOut:_',
    'bgm_kill_context'
  );
  replaceOne(
    /async function p\(t,l,p\)\{if\(o===t\)return;/,
    'function p(...args){const task=__offlinePlayBgm(...args),jobs=window.__offlineBgmJobs??=new Set;jobs.add(task);task.then(()=>jobs.delete(task),()=>jobs.delete(task));return task}async function __offlinePlayBgm(t,l,p){if(o===t)return;',
    'bgm_play_wrap'
  );
  replaceOne(
    /if\(wa\[t\]\.type===va\.DYNAMIC\)return void async function\(t,s\)/,
    'if(wa[t].type===va.DYNAMIC)return await async function(t,s)',
    'bgm_dyn_await'
  );
  replaceOne(
    /await d\(t\);const u=await e\.decodeAudioData\(s\.get\(t\)\.slice\(0\)\);/,
    'await d(t);const u=window.__offlineDecodedBgm?.get(t)??await e.decodeAudioData(s.get(t).slice(0));',
    'bgm_decode_cache'
  );
  replaceOne(
    /BgmLoadFile:d,BgmSetVolume:/,
    'BgmLoadFile:d,BgmPreloadDecoded:async t=>{await d(t);const buffers=window.__offlineDecodedBgm??=new Map;if(!buffers.has(t))buffers.set(t,await e.decodeAudioData(s.get(t).slice(0)))},BgmSetVolume:',
    'bgm_preload'
  );
  replaceOne(
    /BgmDynSetParam:function\((\w+),(\w+)\)\{if\(null==(\w+)\)return;/,
    (m) => `BgmDynSetParam:function(${m[1]},${m[2]}){(window.__offlineDynParams??=new Map).set(${m[1]},${m[2]});if(null==${m[3]})return;`,
    'bgm_dyn_param_remember'
  );
  replaceOne(
    /(\w+)\.primaryGain\.connect\((\w+)\),(\w+)=(\w+),(\w+)=\1,(\w+)\.push\(\1\)/,
    (m) =>
      `${m[1]}.primaryGain.connect(${m[2]}),${m[3]}=${m[4]},window.__offlineDynParams?.forEach((v,k)=>{const i=${m[1]}.comp.paramsMapping.get(k);null!=i&&(${m[1]}.params[i]=v)}),${m[5]}=${m[1]},${m[6]}.push(${m[1]})`,
    'bgm_dyn_param_apply'
  );
  replaceOne(
    /async function (\w+)\((\w+),(\w+)\)\{if\(\2\.audioFiles\.has\(\3\)\)return;if\(\2\.currentlyLoading\.has\(\3\)\)return;/,
    (m) => {
      const [fn, a1, a2] = [m[1], m[2], m[3]];
      return `function ${fn}(${a1},${a2}){const task=__offlineDynFetch(${a1},${a2}),jobs=window.__offlineBgmJobs??=new Set;jobs.add(task);task.then(()=>jobs.delete(task),()=>jobs.delete(task));return task}async function __offlineDynFetch(${a1},${a2}){if(${a1}.audioFiles.has(${a2}))return;if(${a1}.currentlyLoading.has(${a2}))return;`;
    },
    'bgm_dyn_fetch_wrap'
  );
  replaceOne(
    /async function (\w+)\((\w+),(\w+)\)\{\2\.audioFiles\.has\(\3\)&&\(\2\.currentlyDecoding\.has\(\3\)\|\|\2\.audioBuffers\.has\(\3\)\|\|/,
    (m) => {
      const [fn, a1, a2] = [m[1], m[2], m[3]];
      return `function ${fn}(${a1},${a2}){const task=__offlineDynDecode(${a1},${a2}),jobs=window.__offlineBgmJobs??=new Set;jobs.add(task);task.then(()=>jobs.delete(task),()=>jobs.delete(task));return task}async function __offlineDynDecode(${a1},${a2}){${a1}.audioFiles.has(${a2})&&(${a1}.currentlyDecoding.has(${a2})||${a1}.audioBuffers.has(${a2})||`;
    },
    'bgm_dyn_decode_wrap'
  );

  // 8. Disable online multiplayer server connection
  replaceOne(
    /document\.body\.classList\.contains\("banstatus_restrict"\)\|\|(\w+)\.connect\(\)/,
    'document.body.classList.contains("banstatus_restrict")||void 0',
    'disable_ws_connect'
  );

  // 9. Apply optional video config / graphics preset
  const videoOverrides = { ...(appearance?.video || {}), ...(extraVideo || {}) };
  if (graphicsPreset) {
    videoOverrides.graphics = graphicsPreset;
  }
  if (Object.keys(videoOverrides).length > 0) {
    replaceOne(
      /function (\w+)\(\)\{const e=localStorage\.getItem\("userConfig"\);/,
      (m) => {
        const fnName = m[1];
        return `function ${fnName}(){__offlineLoadConfig();Object.assign(${settingsVar}.video,${JSON.stringify(videoOverrides)});}function __offlineLoadConfig(){const e=localStorage.getItem("userConfig");`;
      },
      'userConfig_override'
    );
  }

  // 10. Apply connected skins if provided by .tpse / Tetrio+
  const hasConnectedMinos = Boolean(appearance?.assets?.['/res/skins/minos/connected.png']);
  const hasConnectedGhost = Boolean(appearance?.assets?.['/res/skins/ghost/connected.png']);
  const wantConnected = appearance?.useConnectedSkin !== undefined
    ? Boolean(appearance.useConnectedSkin)
    : (hasConnectedMinos || hasConnectedGhost);
  if (wantConnected && (hasConnectedMinos || hasConnectedGhost)) {
    replaceOne(
      /window\.DEVHOOK_CONNECTED_SKIN=\(\)=>\{([^}]+)\};/,
      (m) => `${m[0]}window.__tpWantConnectedSkin=true;`,
      'connected_skin'
    );
  }

  // 10b. Custom SFX atlas (.tpse) and/or individual audio files (.mp3/.ogg/.wav)
  if ((appearance?.sfxAtlas?.atlasDataUrl && appearance?.sfxAtlas?.sprites) || appearance?.sfxFiles) {
    source += `\n;window.__tpCustomSfx=${JSON.stringify(appearance.sfxAtlas || null)};` +
      `window.__tpCustomSfxFiles=${JSON.stringify(appearance.sfxFiles || null)};` +
      `(function(){` +
      `let __atlasBuf=null,__loading=null;const __fileBufs=Object.create(null);` +
      `window.__tpEnsureCustomSfx=async function(ctx){` +
      `if(!ctx)return null;` +
      `if(__loading)return __loading;` +
      `__loading=(async()=>{` +
      `const tasks=[];` +
      `if(window.__tpCustomSfx?.atlasDataUrl&&!__atlasBuf){` +
      `tasks.push((async()=>{try{const r=await fetch(window.__tpCustomSfx.atlasDataUrl);const ab=await r.arrayBuffer();__atlasBuf=await ctx.decodeAudioData(ab);}catch{}})());` +
      `}` +
      `if(window.__tpCustomSfxFiles){` +
      `for(const [name,url] of Object.entries(window.__tpCustomSfxFiles)){` +
      `tasks.push((async()=>{try{const r=await fetch(url);const ab=await r.arrayBuffer();const buf=await ctx.decodeAudioData(ab);__fileBufs[name]=buf;__fileBufs[name.toLowerCase()]=buf;}catch{}})());` +
      `}` +
      `}` +
      `await Promise.all(tasks);return true;` +
      `})();` +
      `return __loading;` +
      `};` +
      `window.__tpResolveCustomSfx=function(name){` +
      `if(!name)return null;` +
      `const key=String(name);` +
      `const fb=__fileBufs[key]||__fileBufs[key.toLowerCase()];` +
      `if(fb)return{buffer:fb,offset:0,len:fb.duration};` +
      `const sp=window.__tpCustomSfx?.sprites?.[key]||window.__tpCustomSfx?.sprites?.[key.toLowerCase()];` +
      `if(!sp||!__atlasBuf)return null;` +
      `const off=(Array.isArray(sp)?Number(sp[0]):Number(sp.offset||0))/1000;` +
      `const dur=(Array.isArray(sp)?Number(sp[1]):Number(sp.duration||0))/1000;` +
      `if(!(dur>0))return null;` +
      `return{buffer:__atlasBuf,offset:Math.max(0,off),len:dur};` +
      `};` +
      `window.__tpPlayResolvedSfx=function(ctx,resolved,vol,pan,rate){` +
      `if(!ctx||!resolved?.buffer||!(resolved.len>0))return null;` +
      `try{const src=ctx.createBufferSource();src.buffer=resolved.buffer;` +
      `if(typeof rate==='number'&&Number.isFinite(rate)&&rate>0)src.playbackRate.value=rate;` +
      `const g=ctx.createGain();g.gain.value=Math.max(0,Number(vol??1));` +
      `if(typeof ctx.createStereoPanner==='function'&&pan){const p=ctx.createStereoPanner();p.pan.value=Math.max(-1,Math.min(1,Number(pan)||0));src.connect(p);p.connect(g);}else{src.connect(g);}` +
      `g.connect(ctx.destination);src.start(ctx.currentTime,resolved.offset,resolved.len);return src;}catch{return null;}` +
      `};` +
      `})();`;
  }

  // 11. Optional 3-2-1 countdown before GO! in replay mode (GO! always plays)
  replaceOne(
    /this\.PlayZoomInto\(\),e\.countdown\)\)\{const t=e\.stride\?e\.mission\?500:0:e\.precountdown;/,
    'this.PlayZoomInto(),((e.countdown&&!window.__disableReplayCountdown)||window.__enableReplayCountdown))){const t=e.stride?(e.mission?500:0):(window.__enableReplayCountdown?(window.__trdrPrecountdown||400):(window.__disableReplayCountdown?0:e.precountdown));',
    'countdown_enable'
  );
  replaceOne(
    /for\(let t=e\.countdown_count;t>0;t--\)/,
    'for(let t=(window.__enableReplayCountdown?3:(window.__disableReplayCountdown?0:e.countdown_count));t>0;t--)',
    'countdown_count_3'
  );

  // 12. Enable Zenith Tower dynamic background & music from frame 0 when replaying Quick Play 2 (zenith / zenithex)
  if (trVar) {
    const soloStartRe = new RegExp(
      `([a-zA-Z_$][\\w$]*)=new [a-zA-Z_$][\\w$]*\\("replay",\\{replay:\\w+\\}\\),[^;]*\\1\\.on\\("start",\\(function\\(\\)\\{${domFnVar}\\("replaytools"\\)\\.classList\\.remove\\("disabled"\\),${audioVar}\\.BgmPlaySmoothly\\("shiroi-hyoutan"\\);`
    );
    const soloMatchStart = source.match(soloStartRe);
    if (soloMatchStart) {
      const gameVar = soloMatchStart[1];
      replaceOne(
        soloStartRe,
        (m) => {
          const zenithInit =
            `(${gameVar}.__zenithInit={gamemode:e.gamemode,mods:e.replay?.options?.zenith_mods||[]}),` +
            `((e.gamemode==="zenith"||e.gamemode==="zenithex")&&(` +
            `${audioVar}.BgmPlaySmoothlyWithRandom("zenith"),` +
            `${audioVar}.BgmDynSetParam("state",2),` +
            `${audioVar}.BgmDynSetParam("isExpert",e.gamemode==="zenithex"||${gameVar}.__zenithInit.mods.includes("expert")?1:0),` +
            `${audioVar}.BgmDynSetParam("isReverse",${gameVar}.__zenithInit.mods.some(mod=>String(mod).endsWith("_reversed"))?1:0),` +
            `((!${gameVar}.__zenithPres||window.__zenithPres!==${gameVar}.__zenithPres)&&(${gameVar}.__zenithPres=new ${trVar}.Zenith({active:[${gameVar}],inactive:[],primary:${gameVar}},{games:{self:${gameVar},spec:null,get:()=>null,set:()=>{},delete:()=>{}},Find:()=>null,SetSpectate:()=>{},SetPresentation:()=>{}}),window.__zenithPres=${gameVar}.__zenithPres,${gameVar}.__zenithPres._panelSoil?.darkover&&(${gameVar}.__zenithPres._panelSoil.darkover.alpha=0)))` +
            `)),` +
            `${gameVar}.on("start",`;
          const zenithStart =
            `;const __zi=${gameVar}.__zenithInit;` +
            `if(__zi&&(__zi.gamemode==="zenith"||__zi.gamemode==="zenithex")){` +
            `${audioVar}.BgmPlaySmoothlyWithRandom("zenith");` +
            `${audioVar}.BgmDynSetParam("state",2);` +
            `}else{${audioVar}.BgmPlaySmoothly("shiroi-hyoutan");}`;
          return m[0]
            .replace(`${gameVar}.on("start",`, zenithInit)
            .replace(`,${audioVar}.BgmPlaySmoothly("shiroi-hyoutan");`, zenithStart);
        },
        'zenith_replay_start'
      );
      const soloEndRe = new RegExp(
        `(${domFnVar}\\("replaytools"\\)\\.classList\\.add\\("disabled"\\),[a-zA-Z_$][\\w$]*\\.setUnsafeTimeout\\(\\(\\(\\)=>\\{[a-zA-Z_$][\\w$]*\\(!0\\),)(${audioVar}\\.BgmPlaySmoothly\\(.*?\\))(,${domFnVar}\\("replay"\\)\\.classList\\.add\\("hidden"\\))`
      );
      replaceOne(
        soloEndRe,
        (m) =>
          `${m[1]}(window.__zenithPres?(${audioVar}.BgmDynSetParam("state",0),(window.__zenithPres.primary=null),(window.__zenithPres.multiplex?.games&&(window.__zenithPres.multiplex.games.self=null))):${m[2]})${m[3]}`,
        'zenith_replay_end'
      );
    }
  }

  // 13. Ensure getZenithStats().speedrun.splits always exists for Zenith speedrun mode replays
  replaceOne(
    /getZenithStats:\(\)=>([a-zA-Z_$][\w$]*),/,
    (m) =>
      `getZenithStats:()=>((${m[1]}||(${m[1]}={})),${m[1]}.speedrun||(${m[1]}.speedrun={splits:{pb:[0,0,0,0,0,0,0,0,0],gold:[0,0,0,0,0,0,0,0,0]}}),${m[1]}),`,
    'zenith_speedrun_stats'
  );

  // 14. Fix B2B counter stuck at the surge position after a surge break.
  replaceOne(
    /update\((\w+),(\w+)\)\{if\(!this\.parent\.IsFullMode\(\)\)return;if\(!this\.text\)\{if\(!\["set","up","up_large","up_charged"\]\.includes\(\1\)\)return;if\(this\.create\(\2\),!this\.text\)return\}this\._anims\.forEach\(\((\w+)=>(\w+)\.stop\(\3,1\)\)\),this\._anims\.length=0;/,
    (m) =>
      `${m[0]}if(0===this._knownamt&&["set","up","up_large","up_charged"].includes(${m[1]})){if(this.delete(),this.create(${m[2]}),!this.text)return}`,
    'b2b_stuck_surge_position'
  );

  // 15. Bigger B2B counter for Season 1 rules (chaining, no surge); the Big B2B Counter toggle turns it off
  replaceOne(
    /(new \w+\.generic\.ns\.b2b\(this,\{texture:new (\w+)\.Texture\(t,new \2\.Rectangle\(2,214,92,92\)\),font_opts:\{\},size:)22(,y:220\}\))/,
    (m) => `${m[1]}(this.S.setoptions.b2bchaining&&!this.S.setoptions.b2bcharging&&window.__trdrBigB2B===true?30:22)${m[3]}`,
    'b2b_season1_size'
  );

  // 15b. Expose TETR.IO's built-in Now Playing popup function ($i)
  {
    const npMatch = [...source.matchAll(/function ([\w$]+)\((\w+)\)\{if\(!(\w+)\.volume\.music\)return;const (\w+)=(\w+)\("now_playing"\)/g)];
    if (npMatch.length === 1) {
      source = source.replace(npMatch[0][0], `window.__trdrShowNowPlaying=${npMatch[0][1]};${npMatch[0][0]}`);
    }
  }

  // 16. Expose TETR.IO's "apply settings" & "rebuild filters" so the Engine preview can change settings live
  //     (background, invert, bloom, chromatic aberration are only applied by these). Optional: skipped if not found.
  // 17. Replay "next round" delay (1 s after the KO) can be stretched, so the Round Score Screen
  //     plays after the KO animation like in a live match. Optional: skipped if not found.
  {
    const nr = /"next"===(\w+)\?50:500\),void (\w+)\.setUnsafeTimeout\(\(\(\)=>\{(\w+)\.endNow\(\),(\w+)\(\)\}\),"next"===\1\?100:1e3\)/g;
    const found = [...source.matchAll(nr)];
    if (found.length === 1) {
      const [all, mode, timer, game, next] = found[0];
      const rep = `"next"===${mode}?50:(window.__trdrNextRoundDelay||1e3)-500),void ${timer}.setUnsafeTimeout((()=>{${game}.endNow(),${next}()}),"next"===${mode}?100:(window.__trdrNextRoundDelay||1e3))`;
      source = source.slice(0, found[0].index) + rep + source.slice(found[0].index + all.length);
    }
  }

  for (const [pattern, hook] of [
    [/function (\w+)\(\)\{if\(\w+\(\),\w+\.handling\.arr=parseFloat\(/g, '__trdrApplySettings'],
    [/function (\w+)\(\)\{if\((\w+)\)\{if\("ultra"!==\w+\.video\.graphics\)return \2\.filters=null/g, '__trdrRebuildFilters'],
  ]) {
    const found = [...source.matchAll(pattern)];
    if (found.length !== 1) continue;
    const m = found[0];
    const inject = `window.${hook}=()=>${m[1]}();`;
    source = source.slice(0, m.index) + inject + source.slice(m.index);
  }

  // 18. Pro Mode in replays: TETR.IO hides the big objective number behind the board when watching a
  // replay; show it when Trdr's Pro Mode is on
  {
    const find = '!this.parent.S.setoptions.pro&&!this.parent.S.setoptions.zenith||this.parent.S.setoptions.display_replay||(';
    if (source.split(find).length === 2) {
      source = source.replace(find, '!this.parent.S.setoptions.pro&&!this.parent.S.setoptions.zenith||this.parent.S.setoptions.display_replay&&!window.__trdrPro||(');
    } else {
      console.warn('[client-patcher] pro_backer: pattern not found');
    }
  }

  // 19. Background Music "Blitz": hyper velocity doesn't loop in TETR.IO (Blitz is 2 minutes); the runner
  // names it in window.__trdrLoopTrack so it starts over from the beginning in longer replays
  {
    const find = 'i.loop=wa[t].loop,i.loopStart=wa[t].loopStart,i.loopEnd=wa[t].loopEnd,';
    if (source.split(find).length === 2) {
      source = source.replace(
        find,
        'i.loop=wa[t].loop||window.__trdrLoopTrack===t,i.loopStart=window.__trdrLoopTrack===t?0:wa[t].loopStart,i.loopEnd=window.__trdrLoopTrack===t?0:wa[t].loopEnd,'
      );
    } else {
      console.warn('[client-patcher] bgm_loop_track: pattern not found');
    }
  }

  // 20. Old Attack Style (Season 1 floating per-clear counter: "3 + 1" or "4" at clear position)
  {
    const pdKey = 'tp.generic.ns.popup_defense=class extends Qc{';
    const pdIdx = source.indexOf(pdKey);
    if (pdIdx >= 0) {
      const oldAtkClass =
        `tp.generic.ns.old_attack=class extends Qc{` +
        `create(d,off,t={}){` +
        `if("off"===rt.video.actiontext||"some"===rt.video.actiontext)return;` +
        `if(!this.parent.IsFullMode())return;` +
        `if(!d&&!off)return;` +
        `this.activeContainers||(this.activeContainers=new Set);` +
        `const px=zs(Ic.x*(t.x??this.parent.ctx.Wh));` +
        `const py=zs(Ic.x*(Math.min((t.top??t.y??20)-.5,39)-(this.parent.ctx.B-.5)));` +
        `const parts=[];` +
        `if(d>0)parts.push({t:String(d),c:3841227,s:1,pop:!1});` +
        `if(d>0&&off>0)parts.push({t:"+",c:11842740,s:.6,pop:!1});` +
        `if(off>0)parts.push({t:String(off),c:16301056,s:1,pop:!0});` +
        `const c=new o.Container;` +
        `const fSize=zs(Ic.x*1.9);` +
        `const gap=zs(Ic.x*.42);` +
        `let curX=0;const items=[];` +
        `for(const p of parts){` +
        `const txt=new m.Text(p.t,{font:sc.get("hun"),rasterize:"minimal"===rt.video.graphics,fontSize:Math.round(fSize*p.s),weight:700,tint:p.c,anchor:[.5,.5]});` +
        `const w=txt.width;txt.x=curX+w/2;txt.y="+"===p.t?-zs(Ic.x*.06):0;txt.scale.set(p.pop?.7:.5);txt.alpha=1;c.addChild(txt);items.push({txt,pop:p.pop});` +
        `curX+=w+gap;` +
        `}` +
        `c.pivot.x=Math.max(0,(curX-gap)/2);` +
        `c.x=px;c.y=py;c.zIndex=1e3;` +
        `this.parent.H.holder.addChild(c);` +
        `this.activeContainers.add(c);` +
        `const kill=()=>{this.activeContainers?.delete(c);try{c.destroy({children:!0})}catch{}};` +
        `const growAnim={0:{"scale.x":.5,"scale.y":.5,alpha:1,weight:650},.015:{"scale.x":1,"scale.y":1,alpha:1,weight:700},1:{"scale.x":.9,"scale.y":.9,alpha:0,weight:0}};` +
        `const popAnim={0:{"scale.x":.7,"scale.y":.7,alpha:1,weight:700},.03:{"scale.x":1.4,"scale.y":1.4,alpha:1,weight:700},.08:{"scale.x":1.15,"scale.y":1.15,alpha:1,weight:700},.2:{"scale.x":1,"scale.y":1,alpha:1,weight:700},1:{"scale.x":.9,"scale.y":.9,alpha:0,weight:0}};` +
        `if("minimal"!==rt.video.graphics){items.forEach(({txt,pop},i)=>{Tc.animate(txt,pop?popAnim:growAnim,2.0,a(.25,.1,.25,1),0===i?kill:void 0);});}` +
        `else{items.forEach(({txt})=>{txt.scale.set(1);txt.alpha=1;});setTimeout(kill,750);}` +
        `}` +
        `delete(){if(this.activeContainers){for(const c of this.activeContainers)try{c.destroy({children:!0})}catch{}this.activeContainers.clear();}}` +
        `},`;
      source = source.slice(0, pdIdx) + oldAtkClass + source.slice(pdIdx);
    }
    const bounceKey = 'case"bounce":Tc.animate(';
    const bounceIdx = source.indexOf(bounceKey);
    if (bounceIdx >= 0) {
      source =
        source.slice(0, bounceIdx) +
        'case"bounce_fast":Tc.animate(this.text,{0:{y:`${this.options.y}r`,alpha:1,weight:600},.1:{y:this.options.y-10+"r",alpha:1,weight:600},.2:{y:`${this.options.y}r`,alpha:1,weight:600},.52:{y:`${this.options.y}r`,alpha:.95,weight:570},.94:{y:`${this.options.y}r`,alpha:0,weight:0},1:{y:`${this.options.y}r`,alpha:0,weight:0}},6,a(.1,.38,0,.88),(()=>{this.delete()}));break;' +
        source.slice(bounceIdx);
    }
    const fxCombo = 'this.effects.set("combo",new tp.generic.ns.splash(this,{size:60,color:16777215,y:255,animation:"bounce",font_opts:{}}))';
    if (source.split(fxCombo).length === 2) {
      source = source.replace(
        fxCombo,
        `${fxCombo},this.effects.set("spike",new tp.generic.ns.splash(this,{size:39,color:16767332,y:332,animation:"bounce_fast",font_opts:{}})),this.effects.set("old_attack",new tp.generic.ns.old_attack(this,{}))`
      );
    }
    const atkPat = /!(\w+)\.c\.IsServer\(\)&&\((\w+)\.lastoffensive\.defense&&\1\.hm\.H\.board\.fx\("popup_defense"\)\.create\(\2\.lastoffensive\.defense,\{x:\2\.lastoffensive\.x,y:\2\.lastoffensive\.y,evasive:\1\.iom\.IsLocal\(\)\}\),\2\.lastoffensive\.offence\)\)\{([\s\S]*?)\1\.hm\.H\.board\.fx\("popup_offence"\)\.create\(\2\.spike\.count,\{x:\2\.lastoffensive\.x,y:\2\.lastoffensive\.y,evasive:\1\.iom\.IsLocal\(\)\}\)\}/g;
    const found = [...source.matchAll(atkPat)];
    if (found.length === 1) {
      const [all, eVar, tVar, inner] = found[0];
      const cleanRep = `!${eVar}.c.IsServer()&&(window.__trdrOldAttackStyle?((${tVar}.lastoffensive.defense||${tVar}.lastoffensive.offence)&&(${eVar}.hm.H.board.fx("old_attack")?.create(${tVar}.lastoffensive.defense||0,${tVar}.lastoffensive.offence||0,{x:${tVar}.lastoffensive.x,y:${tVar}.lastoffensive.y,top:${tVar}.lastoffensive.top})),${tVar}.lastoffensive.offence):(${tVar}.lastoffensive.defense&&${eVar}.hm.H.board.fx("popup_defense").create(${tVar}.lastoffensive.defense,{x:${tVar}.lastoffensive.x,y:${tVar}.lastoffensive.y,evasive:${eVar}.iom.IsLocal()}),${tVar}.lastoffensive.offence))){${inner}(window.__trdrOldAttackStyle?(${tVar}.spike.count>=10&&${eVar}.hm.H.board.fx("spike")?.create(${tVar}.spike.count+" \\fb3SPIKE")):${eVar}.hm.H.board.fx("popup_offence").create(${tVar}.spike.count,{x:${tVar}.lastoffensive.x,y:${tVar}.lastoffensive.y,evasive:${eVar}.iom.IsLocal()}))}`;
      source = source.slice(0, found[0].index) + cleanRep + source.slice(found[0].index + all.length);
    }
    // Old Attack Style sits above the TOP cleared line (TETR.IO's own popups use the middle one)
    source = source.replace(
      /(\w+)\.lastoffensive\.y=Math\.round\((\w+)\.length\?\2\[Math\.round\(\(\2\.length-1\)\/2\)\]:\1\.falling\.y\)/,
      (m, t, n) => `${m},${t}.lastoffensive.top=${n}.length?Math.min(...${n}):${t}.falling.y`
    );
  }

  return source;
}

/**
 * CSS injected into TETR.IO to completely hide the replay tool UI and non-game chrome
 * while keeping DOM state intact for TETR.IO's internal replay controller.
 */
const HIDE_REPLAY_UI_CSS = `
  #replaytools,
  #replaytools *,
  #replaytools_bar,
  #data_replay,
  #exit_replay,
  #replay .keystone,
  .watch_header .keystone,
  .watch_header .exit,
  #watch_header,
  #chat,
  #social_tray,
  #notifications,
  #sig_bar,
  #corner_links,
  .patchnotes,
  .tooltip {
    display: none !important;
    visibility: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
`;

module.exports = {
  patchTetrioClient,
  HIDE_REPLAY_UI_CSS,
};
